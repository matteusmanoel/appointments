import { z } from "zod";

/**
 * Assistente de configuração inicial ("Falar com uma IA").
 * Núcleo puro: sem banco e sem rede. O cliente OpenAI é injetado.
 */

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type Stage = "whatsapp" | "barbers" | "services" | "hours" | "review" | "done";

export type SetupService = { name: string; price: number; duration_minutes: number };
export type SetupHours = { days: Weekday[]; start: string; end: string };
export type SetupDraft = {
  whatsapp?: string;
  barbers: string[];
  services: SetupService[];
  hours?: SetupHours;
};
export type TurnResult = { reply: string; draft: SetupDraft; stage: Stage; quickReplies?: string[] };

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const draftSchema = z.object({
  whatsapp: z.string().regex(/^\d{12,13}$/).optional(),
  barbers: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  services: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        price: z.number().positive().max(100000),
        duration_minutes: z.number().int().min(1).max(600),
      }),
    )
    .max(30)
    .default([]),
  hours: z.object({ days: z.array(z.enum(WEEKDAYS)).min(1), start: hhmm, end: hhmm }).optional(),
});
export const stageSchema = z.enum(["whatsapp", "barbers", "services", "hours", "review", "done"]);

export const emptyDraft = (): SetupDraft => ({ barbers: [], services: [] });

/** Espelha SERVICE_TEMPLATES (src/lib/service-templates.ts): corte, barba e combo. */
export const DEFAULT_SERVICES: SetupService[] = [
  { name: "Corte", price: 45, duration_minutes: 30 },
  { name: "Barba", price: 30, duration_minutes: 20 },
  { name: "Corte + Barba", price: 70, duration_minutes: 50 },
];

export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

// ---------- parsers ----------

/** Normaliza para DDI 55 com 12–13 dígitos; null se inválido. */
export function parsePhone(text: string): string | null {
  let d = text.replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (!/^55\d{10,11}$/.test(d)) return null;
  return d;
}

const NOT_NAMES = new Set(["e", "ou", "mais", "tambem", "eu", "nao", "sim", "pular", "nenhum"]);

export function parseBarbers(text: string): string[] {
  const cleaned = text
    .replace(/^\s*(os\s+|meus\s+)?(barbeiros?|profissionais|equipe)\s*(s[aã]o|:|-)?\s*/i, "")
    .replace(/^\s*(s[aã]o|tenho|trabalham?|s[oó]\s+eu)\s*:?\s*/i, "");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of cleaned.split(/[,;\n]|\s+e\s+/i)) {
    const name = raw.replace(/[.!?]+$/g, "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 40 || /\d/.test(name) || NOT_NAMES.has(fold(name))) continue;
    const key = fold(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name.replace(/(^|\s)(\p{L})/gu, (_m, p, c: string) => p + c.toUpperCase()));
    if (out.length >= 10) break;
  }
  return out;
}

export function parseServices(text: string): SetupService[] {
  const f = fold(text);
  if (/\b(usar\s+)?(o\s+)?(padrao|template|templates|modelo|modelos)\b/.test(f)) {
    return DEFAULT_SERVICES.map((s) => ({ ...s }));
  }
  const out: SetupService[] = [];
  for (const raw of text.split(/,(?!\d)|;|\n|\s+e\s+/i)) {
    let item = raw.trim();
    if (!item) continue;
    let duration = 30;
    const dm = item.match(/(\d{1,3})\s*(?:min(?:utos?)?\b)/i);
    if (dm) {
      duration = Number(dm[1]);
      item = item.replace(dm[0], " ");
    }
    item = item.replace(/r\$/gi, " ").replace(/\breais\b/gi, " ");
    const pm = item.match(/(\d+(?:[.,]\d{1,2})?)/);
    if (!pm) continue;
    const price = Number(pm[1].replace(",", "."));
    const name = item
      .replace(pm[0], " ")
      .replace(/[-:–]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!name || name.length > 80 || !(price > 0) || duration < 1 || duration > 600) continue;
    out.push({ name: name.charAt(0).toUpperCase() + name.slice(1), price, duration_minutes: duration });
    if (out.length >= 30) break;
  }
  return out;
}

const DAY_TOKENS: Record<string, Weekday> = {
  segunda: "monday", seg: "monday",
  terca: "tuesday", ter: "tuesday",
  quarta: "wednesday", qua: "wednesday",
  quinta: "thursday", qui: "thursday",
  sexta: "friday", sex: "friday",
  sabado: "saturday", sab: "saturday",
  domingo: "sunday", dom: "sunday",
};
const DAY_RE = "(segunda|seg|terca|ter|quarta|qua|quinta|qui|sexta|sex|sabado|sab|domingo|dom)(?:-feira)?";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseHours(text: string): SetupHours | null {
  let f = fold(text);
  let days: Weekday[] = [];
  if (/\btod(os os dias|o dia)\b|\bdiariamente\b/.test(f)) {
    days = [...WEEKDAYS];
    f = f.replace(/\btod(os os dias|o dia)\b|\bdiariamente\b/g, " ");
  } else {
    const range = f.match(new RegExp(`\\b${DAY_RE}\\s*(?:a|ate)\\s*${DAY_RE}\\b`));
    if (range) {
      const a = WEEKDAYS.indexOf(DAY_TOKENS[range[1]]);
      const b = WEEKDAYS.indexOf(DAY_TOKENS[range[2]]);
      for (let i = a; ; i = (i + 1) % 7) {
        days.push(WEEKDAYS[i]);
        if (i === b) break;
      }
      f = f.replace(range[0], " ");
    } else {
      const set = new Set<Weekday>();
      f = f.replace(new RegExp(`\\b${DAY_RE}\\b`, "g"), (m, tok: string) => {
        set.add(DAY_TOKENS[tok]);
        return " ";
      });
      days = WEEKDAYS.filter((d) => set.has(d));
    }
  }
  if (days.length === 0) return null;
  const times: string[] = [];
  for (const m of f.matchAll(/(\d{1,2})(?::(\d{2})|h(\d{2})?)?/g)) {
    const h = Number(m[1]);
    const min = Number(m[2] ?? m[3] ?? 0);
    if (h > 23 || min > 59) return null;
    times.push(`${pad(h)}:${pad(min)}`);
  }
  if (times.length < 2) return null;
  const [start, end] = times;
  if (start >= end) return null;
  return { days, start, end };
}

const DAY_LABEL: Record<Weekday, string> = {
  monday: "seg", tuesday: "ter", wednesday: "qua", thursday: "qui", friday: "sex", saturday: "sáb", sunday: "dom",
};

export function describeHours(h: SetupHours): string {
  const idx = h.days.map((d) => WEEKDAYS.indexOf(d)).sort((a, b) => a - b);
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  const days =
    idx.length === 7
      ? "todos os dias"
      : contiguous && idx.length > 2
        ? `${DAY_LABEL[WEEKDAYS[idx[0]]]} a ${DAY_LABEL[WEEKDAYS[idx[idx.length - 1]]]}`
        : idx.map((i) => DAY_LABEL[WEEKDAYS[i]]).join(", ");
  return `${days}, ${h.start} às ${h.end}`;
}

/** Converte para o formato business_hours aceito por PATCH /api/barbershops. */
export function toBusinessHours(h: SetupHours): Record<Weekday, { start: string; end: string } | null> {
  const out = {} as Record<Weekday, { start: string; end: string } | null>;
  for (const d of WEEKDAYS) out[d] = h.days.includes(d) ? { start: h.start, end: h.end } : null;
  return out;
}

// ---------- guia determinístico ----------

const money = (n: number) => `R$ ${n.toFixed(2).replace(".", ",").replace(",00", "")}`;

function summary(d: SetupDraft): string {
  const lines = [
    `WhatsApp: ${d.whatsapp ? `+${d.whatsapp}` : "não informado"}`,
    `Barbeiros: ${d.barbers.length ? d.barbers.join(", ") : "nenhum"}`,
    `Serviços: ${d.services.length ? d.services.map((s) => `${s.name} (${money(s.price)}, ${s.duration_minutes}min)`).join("; ") : "nenhum"}`,
    `Horário: ${d.hours ? describeHours(d.hours) : "não informado"}`,
  ];
  return lines.join("\n");
}

const ASK: Record<Exclude<Stage, "review" | "done">, { text: string; chips?: string[] }> = {
  whatsapp: { text: "Qual é o WhatsApp da barbearia? Pode mandar com DDD." , chips: ["Pular"] },
  barbers: { text: "Quem atende na barbearia? Mande os nomes separados por vírgula.", chips: ["Só eu"] },
  services: {
    text: "Quais serviços você faz? Ex.: Corte 40, Barba 30 30min. Ou use os serviços padrão.",
    chips: ["Usar padrão"],
  },
  hours: { text: "Qual o horário de funcionamento? Ex.: seg a sáb 9h às 19h.", chips: ["Seg a sáb 9h às 19h", "Todos os dias 10h às 20h"] },
};

function goReview(draft: SetupDraft, prefix: string): TurnResult {
  return {
    reply: `${prefix}\n\nConfira:\n${summary(draft)}\n\nPosso salvar?`,
    draft,
    stage: "review",
    quickReplies: ["Sim", "Não"],
  };
}

function ask(stage: Exclude<Stage, "review" | "done">, draft: SetupDraft, prefix = ""): TurnResult {
  return {
    reply: `${prefix}${prefix ? " " : ""}${ASK[stage].text}`,
    draft,
    stage,
    quickReplies: ASK[stage].chips,
  };
}

const SKIP = /^(pular|pula|depois|nenhum|nenhuma|so eu|apenas eu|sozinho)$/;

export function deterministicTurn(draftIn: SetupDraft, stage: Stage, userMessage: string): TurnResult {
  const draft: SetupDraft = {
    ...draftIn,
    barbers: [...(draftIn.barbers ?? [])],
    services: [...(draftIn.services ?? [])],
  };
  const msg = userMessage.trim();
  const f = fold(msg);

  if (!msg && stage === "whatsapp" && !draft.whatsapp) {
    return {
      reply:
        "Oi! Eu sou o assistente da NavalhIA. Vou configurar sua barbearia com você em poucas perguntas. " +
        ASK.whatsapp.text,
      draft,
      stage: "whatsapp",
      quickReplies: ASK.whatsapp.chips,
    };
  }
  if (!msg) {
    if (stage === "review") return goReview(draft, "Quase lá!");
    if (stage === "done") return { reply: "Tudo pronto!", draft, stage: "done" };
    return ask(stage, draft);
  }

  switch (stage) {
    case "whatsapp": {
      if (SKIP.test(f)) return ask("barbers", draft, "Sem problema, você pode informar depois.");
      const phone = parsePhone(msg);
      if (!phone) return ask("whatsapp", draft, "Não entendi esse número.");
      draft.whatsapp = phone;
      return ask("barbers", draft, `Anotei +${phone}.`);
    }
    case "barbers": {
      if (SKIP.test(f)) return ask("services", draft, "Certo, sem barbeiros por enquanto.");
      const names = parseBarbers(msg);
      if (names.length === 0) return ask("barbers", draft, "Não consegui ler os nomes.");
      draft.barbers = names;
      return ask("services", draft, `Anotei ${names.length === 1 ? "1 barbeiro" : `${names.length} barbeiros`}: ${names.join(", ")}.`);
    }
    case "services": {
      const list = parseServices(msg);
      if (list.length === 0) return ask("services", draft, "Não entendi os serviços.");
      draft.services = list;
      return ask("hours", draft, `Anotei ${list.length === 1 ? "1 serviço" : `${list.length} serviços`}: ${list.map((s) => s.name).join(", ")}.`);
    }
    case "hours": {
      const h = parseHours(msg);
      if (!h) return ask("hours", draft, "Não entendi o horário. Informe os dias e a hora de abrir e fechar.");
      draft.hours = h;
      return goReview(draft, `Horário anotado: ${describeHours(h)}.`);
    }
    case "review": {
      if (/^(sim|s|pode|pode salvar|salvar|ok|confirmo|confirmar|isso|claro|bora)\b/.test(f)) {
        return { reply: "Perfeito! Salvando sua configuração...", draft, stage: "done" };
      }
      if (/whats|telefone|numero/.test(f)) return ask("whatsapp", draft, "Ok.");
      if (/barbeir|equipe/.test(f)) return ask("barbers", draft, "Ok.");
      if (/servic|preco/.test(f)) return ask("services", draft, "Ok.");
      if (/horario|hora|dias/.test(f)) return ask("hours", draft, "Ok.");
      return {
        reply: "Tudo bem. O que você quer mudar?",
        draft,
        stage: "review",
        quickReplies: ["WhatsApp", "Barbeiros", "Serviços", "Horário"],
      };
    }
    default:
      return { reply: "Tudo pronto!", draft, stage: "done" };
  }
}

// ---------- caminho LLM (opcional) ----------

export type ChatClient = {
  chat: {
    completions: {
      create(args: {
        model: string;
        messages: { role: "system" | "user"; content: string }[];
        response_format: { type: "json_object" };
        temperature: number;
        max_tokens: number;
      }): Promise<{ choices: { message: { content: string | null } }[] }>;
    };
  };
};

export const LLM_MODEL = "gpt-4o-mini";

const llmOutput = z.object({
  reply: z.string().min(1).max(800),
  draft: draftSchema,
  stage: stageSchema,
});

const SYSTEM_PROMPT = `Você é o assistente de configuração da NavalhIA, que ajuda o dono de uma barbearia a configurar o sistema em português do Brasil.
Colete, uma coisa por vez e com respostas curtas e amigáveis, nesta ordem: whatsapp, barbers, services, hours. Depois resuma e pergunte "Posso salvar?" (stage "review").
Responda SOMENTE com JSON: {"reply": string, "draft": {"whatsapp"?: "55DDDNUMERO", "barbers": string[], "services": [{"name": string, "price": number, "duration_minutes": number}], "hours"?: {"days": ("monday"|"tuesday"|"wednesday"|"thursday"|"friday"|"saturday"|"sunday")[], "start": "HH:MM", "end": "HH:MM"}}, "stage": "whatsapp"|"barbers"|"services"|"hours"|"review"}.
Preserve o que já está no draft e só altere o que o usuário informou. Nunca use stage "done". Não invente dados.`;

export async function llmTurn(
  client: ChatClient,
  draft: SetupDraft,
  stage: Stage,
  userMessage: string,
): Promise<TurnResult & { mode: "llm" | "guided" }> {
  const fallback = () => ({ ...deterministicTurn(draft, stage, userMessage), mode: "guided" as const });
  // Saudação e confirmação final são sempre determinísticas (sem gastar chamada, sem risco de salvar sem querer).
  if (!userMessage.trim() || stage === "review" || stage === "done") return fallback();
  try {
    const res = await client.chat.completions.create({
      model: LLM_MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify({ stage, draft, message: userMessage }) },
      ],
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 700,
    });
    const content = res.choices?.[0]?.message?.content;
    if (!content) return fallback();
    const parsed = llmOutput.safeParse(JSON.parse(content));
    if (!parsed.success || parsed.data.stage === "done") return fallback();
    const out = parsed.data;
    if (out.stage === "review" && !(out.draft.services.length > 0 && out.draft.hours)) return fallback();
    const normalized: SetupDraft = { ...out.draft };
    return { reply: out.reply, draft: normalized, stage: out.stage, mode: "llm" };
  } catch {
    return fallback();
  }
}
