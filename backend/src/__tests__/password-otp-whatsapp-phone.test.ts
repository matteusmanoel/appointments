import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";

// Env da instância OTP dedicada (valores fictícios; nenhuma chamada real sai).
process.env.UAZAPI_BASE_URL = "https://uazapi.test.local";
process.env.UAZAPI_OTP_INSTANCE_TOKEN = "otp-instance-test";

type Call = { sql: string; params: unknown[] };
const calls: Call[] = [];
let handler: (sql: string, params: unknown[]) => { rows: unknown[] } = () => ({ rows: [] });

let ipCounter = 0;
/** IP diferente por chamada: o rate limit por IP (6/min) não interfere entre casos. */
function nextIp(): string {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
}

const query = vi.fn(async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  return handler(sql, params);
});
const clientQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  return handler(sql, params);
});

vi.mock("../db.js", () => ({
  pool: {
    query: (sql: string, params?: unknown[]) => query(sql, params),
    connect: async () => ({
      query: (sql: string, params?: unknown[]) => clientQuery(sql, params),
      release: () => {},
    }),
  },
}));

const sendPasswordOtpEmail = vi.fn(async () => {});
vi.mock("../lib/ses.js", () => ({
  sendPasswordResetEmail: vi.fn(async () => {}),
  sendPasswordOtpEmail: (...args: unknown[]) => sendPasswordOtpEmail(...(args as [])),
}));

const { app } = await import("../app.js");
const otp = await import("../lib/password-otp.js");

const PROFILE_ID = "11111111-1111-1111-1111-111111111111";
const EXACT = (code: string) =>
  `Seu código de verificação é ${code}, válido por 10 minutos. Para sua segurança, não o compartilhe.`;

type FetchCall = { url: string; body: Record<string, unknown> };
let fetchCalls: FetchCall[] = [];
let menuStatus = 200;
let textStatus = 200;

function installFetch() {
  fetchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      fetchCalls.push({ url: String(url), body });
      const status = String(url).endsWith("/send/menu") ? menuStatus : textStatus;
      return new Response(JSON.stringify({ ok: status < 300 }), { status });
    }),
  );
}

/** Simula o banco: conta encontrada pelo número, sem pedidos recentes. */
function dbWithAccount(matches: Array<{ id: string; email: string; phone: string | null }> = [
  { id: PROFILE_ID, email: "dono@example.com", phone: "45988432998" },
]) {
  handler = (sql) => {
    if (sql.includes("FROM public.profiles p") && sql.includes("ANY($1::text[])")) return { rows: matches };
    if (sql.includes("count(*)")) return { rows: [{ n: 0 }] };
    return { rows: [] };
  };
}

beforeEach(() => {
  calls.length = 0;
  menuStatus = 200;
  textStatus = 200;
  installFetch();
  dbWithAccount();
  sendPasswordOtpEmail.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("password-otp: mensagem e botão", () => {
  it("mensagem é exatamente o texto pedido", () => {
    expect(otp.buildOtpMessage({ code: "449195" })).toBe(
      "Seu código de verificação é 449195, válido por 10 minutos. Para sua segurança, não o compartilhe.",
    );
  });

  it("botão 'Copiar código' usa o formato copy: da Uazapi", () => {
    expect(otp.otpCopyChoice("449195")).toBe("Copiar código|copy:449195");
  });

  it("parseRecoveryPhone aceita máscara, com/sem 55 e com/sem nono dígito", () => {
    for (const raw of ["(45) 98843-2998", "45988432998", "+55 45 98843-2998", "5545988432998", "45 8843-2998", "4588432998"]) {
      const p = otp.parseRecoveryPhone(raw);
      expect(p.ok, raw).toBe(true);
      if (p.ok) {
        expect(p.keys, raw).toContain("45988432998");
        expect(p.sendTo, raw).toBe("5545988432998");
      }
    }
    expect(otp.parseRecoveryPhone("123").ok).toBe(false);
    expect(otp.parseRecoveryPhone("abc").ok).toBe(false);
  });

  it("envia POST /send/menu com a mensagem exata e o botão Copiar código", async () => {
    const out = await otp.sendOtpViaWhatsapp("45988432998", "449195");
    expect(out).toBe("button");
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe("https://uazapi.test.local/send/menu");
    expect(fetchCalls[0].body).toEqual({
      number: "5545988432998",
      type: "button",
      text: EXACT("449195"),
      choices: ["Copiar código|copy:449195"],
    });
  });

  it("se o botão falhar, envia a mesma mensagem exata como texto simples e não loga o código", async () => {
    menuStatus = 500;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await otp.sendOtpViaWhatsapp("5545988432998", "449195");
    expect(out).toBe("text");
    expect(fetchCalls.map((c) => c.url)).toEqual([
      "https://uazapi.test.local/send/menu",
      "https://uazapi.test.local/send/text",
    ]);
    expect(fetchCalls[1].body).toEqual({ number: "5545988432998", text: EXACT("449195") });
    const logged = warn.mock.calls.flat().map(String).join(" ");
    expect(logged).not.toContain("449195");
  });

  it("se botão e texto falharem, lança (o chamador decide o fallback)", async () => {
    menuStatus = 500;
    textStatus = 500;
    await expect(otp.sendOtpViaWhatsapp("45988432998", "449195")).rejects.toThrow();
  });
});

describe("POST /api/auth/otp/request por número vinculado", () => {
  it("busca a conta pelo número com as formas equivalentes e envia o botão", async () => {
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "(45) 8843-2998" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: true, channel: "whatsapp", destination_mask: "+55 ••• ••••" });

    const lookup = calls.find((c) => c.sql.includes("ANY($1::text[])"));
    expect(lookup).toBeTruthy();
    const keys = lookup!.params[0] as string[];
    expect(keys).toEqual(expect.arrayContaining(["45988432998", "4588432998", "5545988432998", "554588432998"]));
    expect(lookup!.sql).toContain("p.phone");

    const insert = calls.find((c) => c.sql.includes("INSERT INTO public.password_reset_otps"));
    expect(insert).toBeTruthy();
    expect(insert!.params[0]).toBe(PROFILE_ID);
    expect(insert!.params[1]).toBe("whatsapp");
    expect(insert!.params[4]).toBe("10");
    // hash, nunca o código em claro
    expect(String(insert!.params[2])).toMatch(/^[0-9a-f]{64}$/);

    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toMatch(/\/send\/menu$/);
    expect(fetchCalls[0].body.number).toBe("5545988432998");
    const text = String(fetchCalls[0].body.text);
    const m = text.match(/^Seu código de verificação é (\d{6}), válido por 10 minutos\. Para sua segurança, não o compartilhe\.$/);
    expect(m).toBeTruthy();
    expect(fetchCalls[0].body.choices).toEqual([`Copiar código|copy:${m![1]}`]);
    expect(insert!.params[2]).toBe(otp.hashOtp(m![1], PROFILE_ID));
  });

  it.each(["45988432998", "5545988432998", "+55 (45) 98843-2998"])("aceita o formato %s", async (phone) => {
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone, channel: "whatsapp" });
    expect(res.status).toBe(200);
    expect(fetchCalls[0]?.body.number).toBe("5545988432998");
  });

  it("número inválido → 400 sem consultar conta nem enviar", async () => {
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "123" });
    expect(res.status).toBe(400);
    expect(fetchCalls).toHaveLength(0);
  });

  it("sem phone e sem email → 400 pedindo o número vinculado", async () => {
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ channel: "whatsapp" });
    expect(res.status).toBe(400);
    expect(String(res.body.error)).toMatch(/WhatsApp vinculado/);
  });

  it("número sem conta → 404 ACCOUNT_NOT_FOUND e nada é enviado", async () => {
    dbWithAccount([]);
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "45988432998" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: "Não encontramos nenhuma conta vinculada a este WhatsApp.",
      code: "ACCOUNT_NOT_FOUND",
    });
    expect(fetchCalls).toHaveLength(0);
    expect(calls.some((c) => c.sql.includes("INSERT INTO public.password_reset_otps"))).toBe(false);
  });

  it("e-mail sem conta → 404 ACCOUNT_NOT_FOUND e nada é enviado", async () => {
    handler = (sql) => {
      if (sql.includes("LOWER(TRIM(p.email))")) return { rows: [] };
      return { rows: [] };
    };
    const res = await request(app)
      .post("/api/auth/otp/request").set("X-Forwarded-For", nextIp())
      .send({ email: "ninguem@example.com", channel: "email" });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: "Não encontramos nenhuma conta cadastrada com este e-mail.",
      code: "ACCOUNT_NOT_FOUND",
    });
    expect(sendPasswordOtpEmail).not.toHaveBeenCalled();
    expect(fetchCalls).toHaveLength(0);
    expect(calls.some((c) => c.sql.includes("INSERT INTO public.password_reset_otps"))).toBe(false);
  });

  it("número vinculado a mais de uma conta → 409 AMBIGUOUS_PHONE e nada é enviado", async () => {
    dbWithAccount([
      { id: PROFILE_ID, email: "a@example.com", phone: "45988432998" },
      { id: "22222222-2222-2222-2222-222222222222", email: "b@example.com", phone: "45988432998" },
    ]);
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "45988432998" });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: "Este WhatsApp está vinculado a mais de uma conta. Use seu e-mail para recuperar a senha.",
      code: "AMBIGUOUS_PHONE",
    });
    expect(fetchCalls).toHaveLength(0);
  });

  it("limite anti-spam por conta continua valendo enquanto há código ativo", async () => {
    handler = (sql) => {
      if (sql.includes("ANY($1::text[])")) return { rows: [{ id: PROFILE_ID, email: "dono@example.com", phone: null }] };
      if (sql.includes("count(*)")) return { rows: [{ n: otp.OTP_MAX_REQUESTS_PER_WINDOW, active: 1 }] };
      return { rows: [] };
    };
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "45988432998" });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe("OTP_RATE_LIMITED");
    expect(fetchCalls).toHaveLength(0);
    expect(calls.some((c) => c.sql.includes("INSERT INTO public.password_reset_otps"))).toBe(false);
  });

  it("reenvio depois que o código anterior expirou gera novo código de 10 min, invalida o antigo e envia", async () => {
    // Janela de 15 min já atingiu o teto, mas nenhum código segue ativo (o anterior expirou).
    handler = (sql) => {
      if (sql.includes("ANY($1::text[])")) return { rows: [{ id: PROFILE_ID, email: "dono@example.com", phone: "45988432998" }] };
      if (sql.includes("count(*)")) return { rows: [{ n: otp.OTP_MAX_REQUESTS_PER_WINDOW, active: 0 }] };
      if (sql.includes("ORDER BY created_at DESC LIMIT 1")) return { rows: [{ recent: false }] };
      return { rows: [] };
    };
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "45988432998", channel: "whatsapp" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: true, channel: "whatsapp", destination_mask: "+55 ••• ••••" });

    const invalidate = calls.find((c) => c.sql.includes("SET consumed_at = now()") && c.sql.includes("consumed_at IS NULL"));
    expect(invalidate).toBeTruthy();
    const insert = calls.find((c) => c.sql.includes("INSERT INTO public.password_reset_otps"));
    expect(insert).toBeTruthy();
    expect(insert!.params[4]).toBe("10");
    expect(calls.indexOf(invalidate!)).toBeLessThan(calls.indexOf(insert!));

    expect(fetchCalls).toHaveLength(1);
    const text = String(fetchCalls[0].body.text);
    const m = text.match(/^Seu código de verificação é (\d{6}), válido por 10 minutos\. Para sua segurança, não o compartilhe\.$/);
    expect(m).toBeTruthy();
    expect(fetchCalls[0].body.choices).toEqual([`Copiar código|copy:${m![1]}`]);
    expect(insert!.params[2]).toBe(otp.hashOtp(m![1], PROFILE_ID));
  });

  it("botão recusado → texto simples com a mesma mensagem", async () => {
    menuStatus = 400;
    const res = await request(app).post("/api/auth/otp/request").set("X-Forwarded-For", nextIp()).send({ phone: "45988432998" });
    expect(res.status).toBe(200);
    expect(res.body.channel).toBe("whatsapp");
    expect(fetchCalls.map((c) => c.url.split("/").slice(-2).join("/"))).toEqual(["send/menu", "send/text"]);
    expect(fetchCalls[1].body.text).toBe(fetchCalls[0].body.text);
  });

  it("e-mail continua funcionando como canal secundário", async () => {
    handler = (sql) => {
      if (sql.includes("LOWER(TRIM(p.email))")) return { rows: [{ id: PROFILE_ID, email: "dono@example.com", phone: "45988432998" }] };
      if (sql.includes("count(*)")) return { rows: [{ n: 0 }] };
      return { rows: [] };
    };
    const res = await request(app)
      .post("/api/auth/otp/request").set("X-Forwarded-For", nextIp())
      .send({ email: "dono@example.com", channel: "email" });
    expect(res.status).toBe(200);
    expect(res.body.channel).toBe("email");
    expect(fetchCalls).toHaveLength(0);
    expect(sendPasswordOtpEmail).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/auth/otp/verify por número vinculado", () => {
  const code = "449195";

  function dbVerify(opts: { expiresOk?: boolean; storedCode?: string } = {}) {
    const { expiresOk = true, storedCode = code } = opts;
    handler = (sql, params) => {
      if (sql.includes("ANY($1::text[])")) return { rows: [{ id: PROFILE_ID, email: "dono@example.com", phone: "45988432998" }] };
      if (sql.includes("FROM public.password_reset_otps") && sql.includes("expires_at > now()")) {
        // O filtro de expiração está na query; se "expirado", o banco não devolve linha.
        expect(sql).toContain("consumed_at IS NULL");
        return expiresOk
          ? { rows: [{ id: "otp-1", code_hash: otp.hashOtp(storedCode, PROFILE_ID), attempts: 0 }] }
          : { rows: [] };
      }
      void params;
      return { rows: [] };
    };
  }

  it("fluxo completo: número com máscara e sem 55 + código certo → 204 e senha trocada", async () => {
    dbVerify();
    const res = await request(app)
      .post("/api/auth/otp/verify")
      .send({ phone: "(45) 8843-2998", code, new_password: "novaSenha123" });
    expect(res.status).toBe(204);
    const upd = calls.find((c) => c.sql.includes("UPDATE public.profiles SET password_hash"));
    expect(upd).toBeTruthy();
    expect(upd!.params[1]).toBe(PROFILE_ID);
    expect(await bcrypt.compare("novaSenha123", String(upd!.params[0]))).toBe(true);
    expect(calls.some((c) => c.sql === "COMMIT")).toBe(true);
  });

  it("código errado → 400 e incrementa tentativas", async () => {
    dbVerify();
    const res = await request(app)
      .post("/api/auth/otp/verify")
      .send({ phone: "5545988432998", code: "000000", new_password: "novaSenha123" });
    expect(res.status).toBe(400);
    expect(calls.some((c) => c.sql.includes("attempts = attempts + 1"))).toBe(true);
  });

  it("código expirado (mais de 10 min) → 400", async () => {
    dbVerify({ expiresOk: false });
    const res = await request(app)
      .post("/api/auth/otp/verify")
      .send({ phone: "45988432998", code, new_password: "novaSenha123" });
    expect(res.status).toBe(400);
    expect(calls.some((c) => c.sql.includes("UPDATE public.profiles SET password_hash"))).toBe(false);
  });

  it("sem phone e sem email → 400", async () => {
    const res = await request(app).post("/api/auth/otp/verify").send({ code, new_password: "novaSenha123" });
    expect(res.status).toBe(400);
  });

  it("TTL padrão é 10 minutos", () => {
    expect(otp.OTP_TTL_MINUTES).toBe(10);
  });
});
