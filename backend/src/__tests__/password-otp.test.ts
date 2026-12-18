import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";
import { app } from "../app.js";
import { pool } from "../db.js";
import {
  generateOtpCode,
  hashOtp,
  verifyOtpHash,
  isValidOtpFormat,
  maskPhone,
  maskEmail,
  buildOtpMessage,
  OTP_LENGTH,
} from "../lib/password-otp.js";

describe("password-otp (funções puras)", () => {
  it("generateOtpCode gera 6 dígitos", () => {
    for (let i = 0; i < 50; i++) {
      const c = generateOtpCode();
      expect(c).toMatch(/^\d{6}$/);
      expect(c.length).toBe(OTP_LENGTH);
    }
  });

  it("hashOtp é determinístico e específico por conta", () => {
    const a = hashOtp("123456", "profile-a");
    expect(hashOtp("123456", "profile-a")).toBe(a);
    expect(hashOtp("123456", "profile-b")).not.toBe(a);
    expect(hashOtp("654321", "profile-a")).not.toBe(a);
  });

  it("verifyOtpHash confere em tempo constante", () => {
    const h = hashOtp("123456", "p1");
    expect(verifyOtpHash("123456", "p1", h)).toBe(true);
    expect(verifyOtpHash("000000", "p1", h)).toBe(false);
    expect(verifyOtpHash("123456", "p2", h)).toBe(false);
  });

  it("isValidOtpFormat aceita só 6 dígitos", () => {
    expect(isValidOtpFormat("123456")).toBe(true);
    expect(isValidOtpFormat("12345")).toBe(false);
    expect(isValidOtpFormat("1234567")).toBe(false);
    expect(isValidOtpFormat("12a456")).toBe(false);
  });

  it("maskPhone / maskEmail não vazam o dado completo", () => {
    expect(maskPhone("5545988432998")).toBe("+55 ••• ••2998");
    expect(maskEmail("ana@gmail.com")).toBe("a••@gmail.com");
  });

  it("buildOtpMessage não usa termos proibidos e inclui o código", () => {
    const msg = buildOtpMessage({ code: "123456" });
    expect(msg).toContain("123456");
    expect(msg.toLowerCase()).not.toMatch(/secret\u00e1ria|no\u002dshow/);
  });
});

const TEST_SLUG_PREFIX = "test-otp-";

describe("POST /api/auth/otp (integração — requer banco)", () => {
  let barbershopId: string | null = null;
  let testEmail: string | null = null;
  let profileId: string | null = null;
  let dbAvailable = false;

  beforeAll(async () => {
    try {
      await pool.query("SELECT 1");
      dbAvailable = true;
    } catch {
      return;
    }
    const slug = `${TEST_SLUG_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    testEmail = `otp-test-${Date.now()}@example.com`;
    const shop = await pool.query<{ id: string }>(
      `INSERT INTO public.barbershops (name, phone, billing_plan, slug, business_hours)
       VALUES ($1, '5545988432998', 'pro', $2, '{"monday":{"start":"09:00","end":"19:00"}}'::jsonb)
       RETURNING id`,
      [`Test OTP ${slug}`, slug]
    );
    barbershopId = shop.rows[0].id;
    const hash = await bcrypt.hash("oldPassword123", 10);
    const prof = await pool.query<{ id: string }>(
      `INSERT INTO public.profiles (user_id, barbershop_id, full_name, email, password_hash, role)
       VALUES (gen_random_uuid(), $1, 'Test User', $2, $3, 'admin') RETURNING id`,
      [barbershopId, testEmail, hash]
    );
    profileId = prof.rows[0].id;
  });

  afterAll(async () => {
    if (testEmail) await pool.query("DELETE FROM public.profiles WHERE email = $1", [testEmail]);
    if (barbershopId) await pool.query("DELETE FROM public.barbershops WHERE id = $1", [barbershopId]);
  });

  it("request: 200 neutro para e-mail inexistente (sem enumeração)", async () => {
    if (!dbAvailable) return;
    await request(app)
      .post("/api/auth/otp/request")
      .send({ email: "nonexistent-otp@example.com" })
      .expect(200)
      .expect((r) => {
        // Resposta anti-enumeração: mesmo shape de uma conta real (máscara plausível, não null).
        expect(r.body.sent).toBe(true);
        expect(typeof r.body.destination_mask).toBe("string");
      });
  });

  it("request: 200 para conta existente e cria OTP no banco", async () => {
    if (!dbAvailable || !testEmail || !profileId) return;
    await request(app).post("/api/auth/otp/request").send({ email: testEmail }).expect(200);
    const r = await pool.query(
      "SELECT 1 FROM public.password_reset_otps WHERE profile_id = $1 AND consumed_at IS NULL",
      [profileId]
    );
    expect(r.rows.length).toBe(1);
  });

  it("verify: código errado → 400 e incrementa tentativas; correto → 204 e nova senha funciona", async () => {
    if (!dbAvailable || !testEmail || !profileId) return;
    // Emite um OTP determinístico direto no banco (como o fluxo real faria).
    await pool.query("UPDATE public.password_reset_otps SET consumed_at = now() WHERE profile_id = $1 AND consumed_at IS NULL", [profileId]);
    await pool.query(
      `INSERT INTO public.password_reset_otps (profile_id, channel, code_hash, destination_mask, expires_at)
       VALUES ($1, 'email', $2, 'a••@example.com', now() + interval '10 minutes')`,
      [profileId, hashOtp("123456", profileId)]
    );

    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email: testEmail, code: "000000", new_password: "novaSenhaOtp1" })
      .expect(400);

    const after = await pool.query<{ attempts: number }>(
      "SELECT attempts FROM public.password_reset_otps WHERE profile_id = $1 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1",
      [profileId]
    );
    expect(Number(after.rows[0].attempts)).toBe(1);

    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email: testEmail, code: "123456", new_password: "novaSenhaOtp1" })
      .expect(204);

    await request(app)
      .post("/api/auth/login")
      .send({ email: testEmail, password: "novaSenhaOtp1" })
      .expect(200);

    // Código já consumido → 400
    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email: testEmail, code: "123456", new_password: "outraSenha2" })
      .expect(400);
  });

  it("verify: OTP expirado → 400", async () => {
    if (!dbAvailable || !testEmail || !profileId) return;
    await pool.query("UPDATE public.password_reset_otps SET consumed_at = now() WHERE profile_id = $1 AND consumed_at IS NULL", [profileId]);
    await pool.query(
      `INSERT INTO public.password_reset_otps (profile_id, channel, code_hash, destination_mask, expires_at)
       VALUES ($1, 'email', $2, 'a••@example.com', now() - interval '1 minute')`,
      [profileId, hashOtp("222222", profileId)]
    );
    await request(app)
      .post("/api/auth/otp/verify")
      .send({ email: testEmail, code: "222222", new_password: "novaSenhaOtp3" })
      .expect(400);
  });
});
