import { Router, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { z } from "zod";
import { pool } from "../db.js";
import { config } from "../config.js";
import { JwtPayload, requireJwt } from "../middleware/auth.js";
import { sendPasswordResetEmail, sendPasswordOtpEmail } from "../lib/ses.js";
import { getSubscriptionAccess } from "../billing-access.js";
import {
  generateOtpCode,
  hashOtp,
  verifyOtpHash,
  isValidOtpFormat,
  maskPhone,
  maskEmail,
  sendOtpViaWhatsapp,
  isWhatsappOtpConfigured,
  parseRecoveryPhone,
  OTP_TTL_MINUTES,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_REQUESTS_PER_WINDOW,
  OTP_REQUEST_WINDOW_MINUTES,
  OTP_RESEND_COOLDOWN_SECONDS,
  type OtpChannel,
} from "../lib/password-otp.js";

const loginBody = z.object({ email: z.string().email(), password: z.string().min(1) });
const forgotPasswordBody = z.object({ email: z.string().email() });
const registerBody = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  full_name: z.string().optional(),
});

const changePasswordBody = z.object({
  current_password: z.string().min(1, "Senha atual é obrigatória"),
  new_password: z.string().min(8, "Nova senha deve ter no mínimo 8 caracteres"),
});

const firstPasswordBody = z.object({
  new_password: z.string().min(8, "Nova senha deve ter no mínimo 8 caracteres"),
});

function generateTempPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 12; i++) s += chars[crypto.randomInt(chars.length)];
  return s;
}

const forgotPasswordRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  message: { error: "Too many requests" },
  standardHeaders: true,
});

export const authRouter = Router();

type AuthProfileRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  barbershop_id: string | null;
  role: string;
  must_change_password: boolean | null;
  billing_plan: string | null;
};

type AuthBarbershopItem = { id: string; name: string; slug: string | undefined; billing_plan: string };

/**
 * Monta o payload de GET /api/auth/me (também devolvido em POST /api/auth/login para o app hidratar a sessão
 * sem chamadas extras). As consultas independentes (unidades da conta + aviso de cobrança) rodam em paralelo.
 */
async function buildAuthProfilePayload(
  row: AuthProfileRow,
  profileId: string,
  currentBarbershopId: string | null
): Promise<Record<string, unknown>> {
  const billingShopId = currentBarbershopId ?? row.barbershop_id;
  const [barbershopsRows, billingAlert] = await Promise.all([
    pool.query<{ id: string; name: string; slug: string | null; billing_plan: string | null }>(
      `SELECT b.id, b.name, b.slug, b.billing_plan
       FROM public.barbershops b
       INNER JOIN public.account_memberships am ON am.account_id = b.account_id
       WHERE am.profile_id = $1
       ORDER BY b.name`,
      [profileId]
    ),
    billingAlertFor(billingShopId),
  ]);
  const barbershops: AuthBarbershopItem[] = barbershopsRows.rows.length > 0
    ? barbershopsRows.rows.map((x) => ({ id: x.id, name: x.name, slug: x.slug ?? undefined, billing_plan: x.billing_plan ?? "pro" }))
    : (row.barbershop_id
        ? [{ id: row.barbershop_id, name: "", slug: undefined, billing_plan: row.billing_plan ?? "pro" }]
        : []);
  if (barbershops.length === 1 && barbershops[0].name === "") {
    const bRow = await pool.query<{ name: string; slug: string | null }>(
      "SELECT name, slug FROM public.barbershops WHERE id = $1",
      [barbershops[0].id]
    );
    if (bRow.rows[0]) {
      barbershops[0].name = bRow.rows[0].name;
      barbershops[0].slug = bRow.rows[0].slug ?? undefined;
    }
  }
  const billingPlanForCurrent =
    barbershops.find((b) => b.id === currentBarbershopId)?.billing_plan ?? row.billing_plan ?? "pro";
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    barbershop_id: currentBarbershopId,
    role: row.role,
    must_change_password: Boolean(row.must_change_password),
    billing_plan: billingPlanForCurrent,
    billing_alert: billingAlert,
    barbershops,
  };
}

authRouter.get("/me", requireJwt, async (req: Request, res: Response): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const profileId = req.auth?.profileId;
  if (!profileId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const r = await pool.query<AuthProfileRow>(
    `SELECT p.id, p.email, p.full_name, p.barbershop_id, p.role, p.must_change_password,
            COALESCE(b.billing_plan, 'pro') AS billing_plan
     FROM public.profiles p
     LEFT JOIN public.barbershops b ON b.id = p.barbershop_id
     WHERE p.id = $1`,
    [profileId]
  );
  if (r.rows.length === 0) {
    res.status(401).json({ error: "Profile not found" });
    return;
  }
  const row = r.rows[0];
  // Current barbershop comes from JWT (switch context), not from profile row, so the selector shows the active unit after switch
  const currentBarbershopId = req.auth?.barbershopId ?? row.barbershop_id;
  res.json(await buildAuthProfilePayload(row, profileId, currentBarbershopId));
});

authRouter.post("/login", async (req: Request, res: Response): Promise<void> => {
  try {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Credenciais inválidas", details: parsed.error.flatten() });
      return;
    }
    const { email, password } = parsed.data;
    const r = await pool.query(
      `SELECT p.id, p.user_id, p.barbershop_id, p.full_name, p.email, p.role, p.password_hash, p.must_change_password,
              COALESCE(b.billing_plan, 'pro') AS billing_plan
       FROM public.profiles p
       LEFT JOIN public.barbershops b ON b.id = p.barbershop_id
       WHERE LOWER(TRIM(p.email)) = LOWER(TRIM($1))`,
      [email]
    );
    if (r.rows.length === 0) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    const row = r.rows[0];
    const passwordHash = row.password_hash != null ? String(row.password_hash).trim() : null;
    if (!passwordHash) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    const ok = await bcrypt.compare(password, passwordHash);
    if (!ok) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    const payload: JwtPayload = {
      profileId: row.id,
      barbershopId: row.barbershop_id,
      role: row.role,
      email: row.email ?? email,
    };
    const token = jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
    // Campos antigos mantidos exatamente como antes (clientes antigos não quebram). `me` traz o MESMO payload de
    // GET /api/auth/me, para o app hidratar a sessão sem 2 chamadas extras depois do login.
    const legacyProfile = {
      id: row.id,
      email,
      full_name: row.full_name,
      barbershop_id: row.barbershop_id,
      role: row.role,
      must_change_password: Boolean(row.must_change_password),
      billing_plan: row.billing_plan ?? "pro",
    };
    let me: Record<string, unknown> | undefined;
    try {
      me = await buildAuthProfilePayload(
        {
          id: row.id,
          email: row.email ?? null,
          full_name: row.full_name,
          barbershop_id: row.barbershop_id,
          role: row.role,
          must_change_password: row.must_change_password,
          billing_plan: row.billing_plan,
        },
        row.id,
        row.barbershop_id
      );
      // /me devolve o e-mail gravado no perfil; mantém o mesmo valor.
      me.email = row.email;
    } catch (err) {
      // Hidratação é otimização: se falhar, o login continua válido e o app busca /me como antes.
      console.warn("[auth/login] profile hydration failed:", err instanceof Error ? err.message : err);
    }
    res.json({ token, profile: legacyProfile, ...(me ? { me } : {}) });
  } catch (err) {
    console.error("[auth/login] error:", err);
    res.status(500).json({ error: "Login failed. Try again or contact support." });
  }
});

const RESET_TOKEN_TTL_MIN = 30;
const resetPasswordBody = z.object({
  token: z.string().min(32).max(200),
  new_password: z.string().min(8, "Nova senha deve ter no mínimo 8 caracteres"),
});
const hashToken = (t: string): string => crypto.createHash("sha256").update(t).digest("hex");

const resetPasswordRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: "Too many requests" },
  standardHeaders: true,
});

/**
 * Recuperação de senha por token de uso único (30 min). Nada muda na conta até o token ser usado.
 * Resposta idêntica (204) para e-mail existente ou não, para não revelar quem é cliente.
 */
authRouter.post("/forgot-password", forgotPasswordRateLimit, async (req: Request, res: Response): Promise<void> => {
  const parsed = forgotPasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(204).send();
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  try {
    const r = await pool.query<{ id: string }>(
      "SELECT id FROM public.profiles WHERE LOWER(TRIM(email)) = $1 LIMIT 1",
      [email]
    );
    const profileId = r.rows[0]?.id;
    if (profileId) {
      // Limite por conta (compartilhado via banco, vale também em Lambda): no máx. 3 pedidos / 15 min.
      const recent = await pool.query<{ n: string }>(
        "SELECT count(*)::int AS n FROM public.password_reset_tokens WHERE profile_id = $1 AND created_at > now() - interval '15 minutes'",
        [profileId]
      );
      if (Number(recent.rows[0]?.n ?? 0) < 3) {
        const token = crypto.randomBytes(32).toString("hex");
        await pool.query(
          "UPDATE public.password_reset_tokens SET used_at = now() WHERE profile_id = $1 AND used_at IS NULL",
          [profileId]
        );
        await pool.query(
          `INSERT INTO public.password_reset_tokens (profile_id, token_hash, expires_at)
           VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
          [profileId, hashToken(token), String(RESET_TOKEN_TTL_MIN)]
        );
        if (config.fromEmail) {
          const appUrl = config.appUrl.replace(/\/$/, "");
          try {
            await sendPasswordResetEmail({
              to: parsed.data.email,
              appUrl,
              resetUrl: `${appUrl}/login?reset_token=${token}`,
            });
          } catch (err) {
            console.error("[auth/forgot-password] email send failed:", err);
          }
        }
      }
    }
  } catch (err) {
    console.error("[auth/forgot-password] error:", err);
  }
  res.status(204).send();
});

authRouter.post("/reset-password", resetPasswordRateLimit, async (req: Request, res: Response): Promise<void> => {
  const parsed = resetPasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Link inválido ou senha muito curta (mínimo 8 caracteres)." });
    return;
  }
  const { token, new_password } = parsed.data;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const used = await client.query<{ profile_id: string }>(
      `UPDATE public.password_reset_tokens SET used_at = now()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
       RETURNING profile_id`,
      [hashToken(token)]
    );
    if (used.rows.length === 0) {
      await client.query("ROLLBACK");
      res.status(400).json({ error: "Link inválido ou expirado. Peça um novo em «Esqueci minha senha»." });
      return;
    }
    const hash = await bcrypt.hash(new_password, 10);
    await client.query(
      "UPDATE public.profiles SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2",
      [hash, used.rows[0]!.profile_id]
    );
    await client.query(
      "UPDATE public.password_reset_tokens SET used_at = now() WHERE profile_id = $1 AND used_at IS NULL",
      [used.rows[0]!.profile_id]
    );
    await client.query("COMMIT");
    res.status(204).send();
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[auth/reset-password] error:", e);
    res.status(500).json({ error: "Erro ao redefinir a senha." });
  } finally {
    client.release();
  }
});

// ------------------------------------------------------------------
// OTP de recuperação de acesso: WhatsApp pelo número vinculado à conta (principal)
// + e-mail (secundário, pelo e-mail da conta).
// ------------------------------------------------------------------
const otpRequestBody = z.object({
  phone: z.string().min(1).max(25).optional(),
  email: z.string().email().optional(),
  channel: z.enum(["whatsapp", "email"]).optional(),
});
const otpVerifyBody = z.object({
  phone: z.string().min(1).max(25).optional(),
  email: z.string().email().optional(),
  code: z.string().min(1).max(12),
  new_password: z.string().min(8, "Nova senha deve ter no mínimo 8 caracteres"),
});

const otpRequestRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 6,
  message: { error: "Too many requests" },
  standardHeaders: true,
});
const otpVerifyRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  message: { error: "Too many requests" },
  standardHeaders: true,
});

type OtpAccount = { id: string; email: string; phone: string | null };

/**
 * Localiza a(s) conta(s) vinculada(s) a um número de WhatsApp.
 * Número vinculado = profiles.phone; quando o perfil não tem telefone, vale o telefone da
 * barbearia (barbershops.phone) para perfis admin/manager.
 * Compara só dígitos contra as formas equivalentes (com/sem 55, com/sem nono dígito, máscara).
 */
async function findAccountsByLinkedPhone(keys: string[]): Promise<OtpAccount[]> {
  if (keys.length === 0) return [];
  const r = await pool.query<OtpAccount>(
    `SELECT DISTINCT p.id, p.email,
            COALESCE(NULLIF(regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g'), ''), b.phone) AS phone
     FROM public.profiles p
     LEFT JOIN public.barbershops b ON b.id = p.barbershop_id
     WHERE regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g') = ANY($1::text[])
        OR (
          regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g') = ''
          AND p.role IN ('admin', 'manager')
          AND regexp_replace(COALESCE(b.phone, ''), '\\D', '', 'g') = ANY($1::text[])
        )
     LIMIT 3`,
    [keys]
  );
  return r.rows;
}

async function findAccountByEmail(email: string): Promise<OtpAccount | null> {
  const r = await pool.query<OtpAccount>(
    `SELECT p.id, p.email, b.phone
     FROM public.profiles p
     LEFT JOIN public.barbershops b ON b.id = p.barbershop_id
     WHERE LOWER(TRIM(p.email)) = $1
     LIMIT 1`,
    [email]
  );
  return r.rows[0] ?? null;
}

/**
 * Pede um código OTP para recuperar o acesso.
 * - WhatsApp (principal): recebe o número vinculado à conta ({ phone }), localiza a conta por ele
 *   e envia o código de 6 dígitos (10 min) para esse número, com o botão "Copiar código".
 * - E-mail (secundário): recebe { email, channel: "email" }.
 * - Compatibilidade: { email } sem phone no canal WhatsApp mantém o fluxo antigo (conta pelo e-mail).
 *
 * Checagem prévia da conta (pedido do produto): só responde 200 quando a conta existe e o código foi gerado.
 * - WhatsApp sem conta vinculada → 404 ACCOUNT_NOT_FOUND.
 * - E-mail sem conta cadastrada → 404 ACCOUNT_NOT_FOUND.
 * - WhatsApp vinculado a mais de uma conta → 409 AMBIGUOUS_PHONE (orienta usar o e-mail).
 * O rate limit por IP (otpRequestRateLimit) continua valendo antes desta checagem.
 */
authRouter.post("/otp/request", otpRequestRateLimit, async (req: Request, res: Response): Promise<void> => {
  const parsed = otpRequestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Dados inválidos" });
    return;
  }
  const requested: OtpChannel = parsed.data.channel ?? "whatsapp";
  const email = parsed.data.email?.trim().toLowerCase() ?? "";
  const byPhone = requested === "whatsapp" && Boolean(parsed.data.phone);

  if (requested === "email" && !email) {
    res.status(400).json({ error: "Informe o e-mail da conta." });
    return;
  }
  if (requested === "whatsapp" && !parsed.data.phone && !email) {
    res.status(400).json({ error: "Informe o número de WhatsApp vinculado à conta." });
    return;
  }

  let phoneInfo: ReturnType<typeof parseRecoveryPhone> | null = null;
  if (byPhone) {
    phoneInfo = parseRecoveryPhone(parsed.data.phone);
    if (!phoneInfo.ok) {
      res.status(400).json({ error: "Número inválido. Informe DDD + número, ex.: (11) 98888-7777." });
      return;
    }
  }

  // Máscara pública: nunca revela dígitos reais do telefone; o e-mail é derivado do valor submetido (minúsculo).
  const publicMask = (ch: OtpChannel): string => (ch === "whatsapp" ? "+55 ••• ••••" : maskEmail(email));
  const notFound = byPhone
    ? { error: "Não encontramos nenhuma conta vinculada a este WhatsApp.", code: "ACCOUNT_NOT_FOUND" }
    : { error: "Não encontramos nenhuma conta cadastrada com este e-mail.", code: "ACCOUNT_NOT_FOUND" };
  try {
    let row: OtpAccount | null = null;
    if (byPhone && phoneInfo?.ok) {
      const matches = await findAccountsByLinkedPhone(phoneInfo.keys);
      if (matches.length > 1) {
        // Número vinculado a mais de uma conta: não escolhe por conta própria; orienta usar o e-mail.
        console.warn("[auth/otp] número vinculado a mais de uma conta; pedido recusado");
        res.status(409).json({
          error: "Este WhatsApp está vinculado a mais de uma conta. Use seu e-mail para recuperar a senha.",
          code: "AMBIGUOUS_PHONE",
        });
        return;
      }
      row = matches[0] ?? null;
    } else {
      row = await findAccountByEmail(email);
    }
    if (!row) {
      res.status(404).json(notFound);
      return;
    }

    // Anti-spam por conta (compartilhado via banco, vale também em Lambda).
    // Conta os pedidos da janela E se ainda existe um código ativo (não consumido e não expirado).
    const recent = await pool.query<{ n: string; active: string }>(
      `SELECT count(*)::int AS n,
              count(*) FILTER (WHERE consumed_at IS NULL AND expires_at > now())::int AS active
       FROM public.password_reset_otps
       WHERE profile_id = $1 AND created_at > now() - ($2 || ' minutes')::interval`,
      [row.id, String(OTP_REQUEST_WINDOW_MINUTES)]
    );
    const recentCount = Number(recent.rows[0]?.n ?? 0);
    const activeCount = Number(recent.rows[0]?.active ?? 0);
    // Enquanto há código válido, o teto por conta segura reenvios repetidos.
    // Depois que o código expira (ou é consumido), o reenvio precisa funcionar: o teto da janela
    // de 15 min não pode bloquear um novo código, porque a validade é de 10 min e o usuário
    // volta a pedir justamente depois de expirar. Nesse caso valem o rate limit por IP e um
    // intervalo mínimo entre envios (abaixo).
    if (recentCount >= OTP_MAX_REQUESTS_PER_WINDOW && activeCount > 0) {
      res.setHeader("Retry-After", String(OTP_REQUEST_WINDOW_MINUTES * 60));
      res.status(429).json({
        error: "Muitos códigos pedidos em pouco tempo. Aguarde alguns minutos e tente de novo.",
        code: "OTP_RATE_LIMITED",
      });
      return;
    }
    if (activeCount === 0 && recentCount > 0) {
      const last = await pool.query<{ recent: boolean }>(
        `SELECT created_at > now() - ($2 || ' seconds')::interval AS recent
         FROM public.password_reset_otps
         WHERE profile_id = $1
         ORDER BY created_at DESC LIMIT 1`,
        [row.id, String(OTP_RESEND_COOLDOWN_SECONDS)]
      );
      if (last.rows[0]?.recent) {
        res.setHeader("Retry-After", String(OTP_RESEND_COOLDOWN_SECONDS));
        res.status(429).json({
          error: "Aguarde um instante antes de pedir outro código.",
          code: "OTP_RATE_LIMITED",
        });
        return;
      }
    }

    // No fluxo por número, o código vai para o número informado (que é o vinculado à conta).
    const phoneDigits =
      byPhone && phoneInfo?.ok ? phoneInfo.sendTo : (row.phone ?? "").replace(/\D/g, "");
    const canWhatsapp = requested === "whatsapp" && isWhatsappOtpConfigured() && phoneDigits.length >= 10;

    const code = generateOtpCode();
    let usedChannel: OtpChannel = canWhatsapp ? "whatsapp" : "email";
    let destinationMask = usedChannel === "whatsapp" ? maskPhone(phoneDigits) : maskEmail(row.email);

    // Invalida códigos anteriores ainda ativos antes de emitir um novo.
    await pool.query(
      "UPDATE public.password_reset_otps SET consumed_at = now() WHERE profile_id = $1 AND consumed_at IS NULL",
      [row.id]
    );
    await pool.query(
      `INSERT INTO public.password_reset_otps (profile_id, channel, code_hash, destination_mask, expires_at)
       VALUES ($1, $2, $3, $4, now() + ($5 || ' minutes')::interval)`,
      [row.id, usedChannel, hashOtp(code, row.id), destinationMask, String(OTP_TTL_MINUTES)]
    );

    let delivered = false;
    if (usedChannel === "whatsapp") {
      try {
        await sendOtpViaWhatsapp(phoneDigits, code);
        delivered = true;
      } catch (err) {
        console.error("[auth/otp] WhatsApp send failed, falling back to email:", err);
      }
    }
    if (!delivered) {
      // Fallback para e-mail (ou canal e-mail pedido explicitamente).
      usedChannel = "email";
      destinationMask = maskEmail(row.email);
      await pool.query(
        "UPDATE public.password_reset_otps SET channel = 'email', destination_mask = $2 WHERE profile_id = $1 AND consumed_at IS NULL",
        [row.id, destinationMask]
      );
      if (config.fromEmail) {
        try {
          await sendPasswordOtpEmail({
            to: row.email,
            appUrl: config.appUrl.replace(/\/$/, ""),
            code,
            ttlMinutes: OTP_TTL_MINUTES,
          });
          delivered = true;
        } catch (err) {
          console.error("[auth/otp] email send failed:", err);
        }
      }
    }

    res.status(200).json({ sent: true, channel: usedChannel, destination_mask: publicMask(usedChannel) });
  } catch (err) {
    console.error("[auth/otp/request] error:", err);
    res.status(500).json({ error: "Não foi possível enviar o código. Tente novamente em alguns minutos." });
  }
});

/** Verifica o código OTP e troca a senha. Aceita o número vinculado (WhatsApp) ou o e-mail (secundário). */
authRouter.post("/otp/verify", otpVerifyRateLimit, async (req: Request, res: Response): Promise<void> => {
  const parsed = otpVerifyBody.safeParse(req.body);
  if (!parsed.success || (!parsed.data.phone && !parsed.data.email)) {
    res.status(400).json({ error: "Dados inválidos. Verifique o código e a nova senha (mínimo 8 caracteres)." });
    return;
  }
  const code = parsed.data.code.trim();
  if (!isValidOtpFormat(code)) {
    res.status(400).json({ error: "Código inválido. Use os 6 dígitos recebidos." });
    return;
  }
  const invalid = { error: "Código inválido ou expirado. Peça um novo." };
  let phoneKeys: string[] | null = null;
  if (parsed.data.phone) {
    const info = parseRecoveryPhone(parsed.data.phone);
    if (!info.ok) {
      res.status(400).json(invalid);
      return;
    }
    phoneKeys = info.keys;
  }
  const email = parsed.data.email?.trim().toLowerCase() ?? "";

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let profileId: string | undefined;
    if (phoneKeys) {
      const matches = await findAccountsByLinkedPhone(phoneKeys);
      profileId = matches.length === 1 ? matches[0].id : undefined;
    } else {
      const acc = await findAccountByEmail(email);
      profileId = acc?.id;
    }
    if (!profileId) {
      await client.query("ROLLBACK");
      res.status(400).json(invalid);
      return;
    }
    const otp = await client.query<{ id: string; code_hash: string; attempts: number }>(
      `SELECT id, code_hash, attempts FROM public.password_reset_otps
       WHERE profile_id = $1 AND consumed_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1
       FOR UPDATE`,
      [profileId]
    );
    const otpRow = otp.rows[0];
    if (!otpRow) {
      await client.query("ROLLBACK");
      res.status(400).json(invalid);
      return;
    }
    if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      await client.query(
        "UPDATE public.password_reset_otps SET consumed_at = now() WHERE id = $1",
        [otpRow.id]
      );
      await client.query("COMMIT");
      res.status(400).json({ error: "Muitas tentativas. Peça um novo código." });
      return;
    }
    if (!verifyOtpHash(code, profileId, otpRow.code_hash)) {
      await client.query(
        "UPDATE public.password_reset_otps SET attempts = attempts + 1 WHERE id = $1",
        [otpRow.id]
      );
      await client.query("COMMIT");
      res.status(400).json({ error: "Código incorreto. Confira os 6 dígitos e tente de novo." });
      return;
    }
    // Sucesso: consome o código, troca a senha e invalida tokens/otps pendentes.
    const hash = await bcrypt.hash(parsed.data.new_password, 10);
    await client.query(
      "UPDATE public.profiles SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2",
      [hash, profileId]
    );
    await client.query(
      "UPDATE public.password_reset_otps SET consumed_at = now() WHERE profile_id = $1 AND consumed_at IS NULL",
      [profileId]
    );
    await client.query(
      "UPDATE public.password_reset_tokens SET used_at = now() WHERE profile_id = $1 AND used_at IS NULL",
      [profileId]
    );
    await client.query("COMMIT");
    res.status(204).send();
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[auth/otp/verify] error:", err);
    res.status(500).json({ error: "Erro ao redefinir a senha." });
  } finally {
    client.release();
  }
});

authRouter.patch("/password", requireJwt, async (req: Request, res: Response): Promise<void> => {
  const profileId = req.auth?.profileId;
  if (!profileId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const parsed = changePasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const { current_password, new_password } = parsed.data;
  const r = await pool.query(
    "SELECT password_hash FROM public.profiles WHERE id = $1",
    [profileId]
  );
  if (r.rows.length === 0) {
    res.status(401).json({ error: "Profile not found" });
    return;
  }
  const row = r.rows[0];
  if (!row.password_hash) {
    res.status(400).json({ error: "Senha não configurada para esta conta" });
    return;
  }
  const ok = await bcrypt.compare(current_password, row.password_hash);
  if (!ok) {
    res.status(401).json({ error: "Senha atual incorreta" });
    return;
  }
  const password_hash = await bcrypt.hash(new_password, 10);
  await pool.query(
    "UPDATE public.profiles SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2",
    [password_hash, profileId]
  );
  res.status(204).send();
});

/**
 * First access: set a new password without knowing the temporary password.
 * Only allowed when must_change_password = true.
 */
authRouter.post("/first-password", requireJwt, async (req: Request, res: Response): Promise<void> => {
  const profileId = req.auth?.profileId;
  if (!profileId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const parsed = firstPasswordBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const r = await pool.query<{ must_change_password: boolean }>(
    "SELECT must_change_password FROM public.profiles WHERE id = $1",
    [profileId]
  );
  if (r.rows.length === 0) {
    res.status(401).json({ error: "Profile not found" });
    return;
  }
  if (!r.rows[0].must_change_password) {
    res.status(400).json({ error: "Senha já foi definida para esta conta" });
    return;
  }
  const password_hash = await bcrypt.hash(parsed.data.new_password, 10);
  await pool.query(
    "UPDATE public.profiles SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2",
    [password_hash, profileId]
  );
  res.status(204).send();
});

const switchBarbershopBody = z.object({ barbershop_id: z.string().uuid() });

authRouter.post("/switch-barbershop", requireJwt, async (req: Request, res: Response): Promise<void> => {
  const profileId = req.auth?.profileId;
  if (!profileId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const parsed = switchBarbershopBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "barbershop_id inválido", details: parsed.error.flatten() });
    return;
  }
  const { barbershop_id } = parsed.data;
  const r = await pool.query<{ id: string; role: string; email: string }>(
    `SELECT b.id, p.role, p.email
     FROM public.barbershops b
     INNER JOIN public.account_memberships am ON am.account_id = b.account_id
     INNER JOIN public.profiles p ON p.id = am.profile_id
     WHERE am.profile_id = $1 AND b.id = $2`,
    [profileId, barbershop_id]
  );
  if (r.rows.length === 0) {
    const fallback = await pool.query<{ role: string; email: string }>(
      `SELECT p.role, p.email FROM public.profiles p WHERE p.id = $1 AND p.barbershop_id = $2`,
      [profileId, barbershop_id]
    );
    if (fallback.rows.length === 0) {
      res.status(403).json({ error: "Você não tem acesso a esta unidade" });
      return;
    }
    const row = fallback.rows[0];
    const payload: JwtPayload = {
      profileId,
      barbershopId: barbershop_id,
      role: row.role,
      email: row.email ?? "",
    };
    const token = jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
    res.json({ token, barbershop_id });
    return;
  }
  const row = r.rows[0];
  const payload: JwtPayload = {
    profileId,
    barbershopId: row.id,
    role: row.role,
    email: row.email ?? "",
  };
  const token = jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
  res.json({ token, barbershop_id: row.id });
});

authRouter.post("/register", async (req: Request, res: Response): Promise<void> => {
  const parsed = registerBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
    return;
  }
  const { email, password, full_name } = parsed.data;
  const existing = await pool.query("SELECT 1 FROM public.profiles WHERE email = $1", [email]);
  if (existing.rows.length > 0) {
    res.status(409).json({ error: "Email already registered" });
    return;
  }
  // Tenant isolation: only BARBERSHOP_ID from env (e.g. seed/bootstrap). New tenants come from billing webhook.
  const barbershopId = config.barbershopId;
  if (!barbershopId) {
    res.status(400).json({ error: "Registration disabled; use checkout to create an account" });
    return;
  }
  const password_hash = await bcrypt.hash(password, 10);
  const idResult = await pool.query(
    `INSERT INTO public.profiles (user_id, barbershop_id, full_name, email, password_hash, role)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, 'admin')
     RETURNING id, user_id, barbershop_id, full_name, email, role`,
    [barbershopId, full_name ?? null, email, password_hash]
  );
  const row = idResult.rows[0];
  const planRow = await pool.query(
    "SELECT COALESCE(billing_plan, 'pro') AS billing_plan FROM public.barbershops WHERE id = $1",
    [row.barbershop_id]
  );
  const billingPlan = planRow.rows[0]?.billing_plan ?? "pro";
  const payload: JwtPayload = {
    profileId: row.id,
    barbershopId: row.barbershop_id,
    role: row.role,
    email: row.email,
  };
  const token = jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn } as jwt.SignOptions);
  res.status(201).json({
    token,
    profile: {
      id: row.id,
      email: row.email,
      full_name: row.full_name,
      barbershop_id: row.barbershop_id,
      role: row.role,
      billing_plan: billingPlan,
    },
  });
});

/** Aviso de cobrança para o painel (null quando está tudo certo). */
async function billingAlertFor(barbershopId: string | null | undefined): Promise<{ level: "grace" | "blocked"; message: string; ends_at: string | null } | null> {
  if (!barbershopId) return null;
  const a = await getSubscriptionAccess(barbershopId);
  if (a.level === "ok" || !a.message) return null;
  return { level: a.level, message: a.message, ends_at: a.graceEndsAt ? a.graceEndsAt.toISOString() : null };
}
