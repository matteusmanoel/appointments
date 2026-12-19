const API_BASE = import.meta.env.VITE_API_URL ?? "";

if (import.meta.env.DEV && typeof window !== "undefined") {
  const mode = API_BASE ? "direct" : "proxy (same-origin /api)";
  console.debug("[api] dev:", mode, API_BASE ? `→ ${API_BASE}` : "");
}

/** Erro lançado em 401 para que o React Query não faça retry (evita dezenas de requisições falhando). */
export class AuthError extends Error {
  constructor(message = "Sessão expirada") {
    super(message);
    this.name = "AuthError";
  }
}

/** Erro HTTP da API com o status, para a UI decidir a mensagem (ex.: 401 de credencial vs. 5xx/rede). */
export class ApiError extends Error {
  status: number;
  /** Código de negócio devolvido pelo backend (ex.: ACCOUNT_NOT_FOUND), quando existir. */
  code?: string;
  /** Corpo JSON da resposta de erro, quando houver. */
  data?: Record<string, unknown>;
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    if (data) {
      this.data = data;
      if (typeof data.code === "string") this.code = data.code;
    }
  }
}

/**
 * 401 que significa "dado informado errado", não "sessão expirada": não pode deslogar nem redirecionar.
 * Login/registro, e a troca de senha quando a senha atual está errada (backend: "Senha atual incorreta").
 */
function isFormCredentialRejection(path: string, serverMessage: unknown): boolean {
  if (/\/api\/auth\/(login|register)\b/.test(path)) return true;
  if (/\/api\/auth\/password\b/.test(path) && typeof serverMessage === "string" && /senha atual/i.test(serverMessage)) return true;
  return false;
}

export const getToken = (): string | null => localStorage.getItem("token");

export function setToken(token: string): void {
  localStorage.setItem("token", token);
}

export function clearToken(): void {
  localStorage.removeItem("token");
}

/** When "__all__", list endpoints request data for all barbershops in the account. Set by AuthContext. */
let barbershopScope: "__all__" | null = null;
export function setBarbershopScope(scope: "__all__" | null): void {
  barbershopScope = scope;
}
export function getBarbershopScope(): "__all__" | null {
  return barbershopScope;
}

/** Default request timeout (ms). Prevents infinite loading on slow/hung endpoints. */
const DEFAULT_API_TIMEOUT_MS = 15_000;

export async function api<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = DEFAULT_API_TIMEOUT_MS, ...fetchOptions } = options;
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const token = getToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(fetchOptions.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal ?? controller.signal,
    });
  } catch (e) {
    clearTimeout(timeoutId);
    if (e instanceof Error) {
      if (e.name === "AbortError") {
        throw new Error("A requisição demorou demais. Tente novamente.");
      }
      throw e;
    }
    throw e;
  }
  clearTimeout(timeoutId);

  if (res.status === 401) {
    const data = await res.json().catch(() => ({}));
    if (!isFormCredentialRejection(path, data?.error)) {
      clearToken();
      localStorage.removeItem("profile");
      window.location.href = "/login";
      throw new AuthError("Sessão expirada");
    }
    throw new ApiError(typeof data?.error === "string" ? data.error : "E-mail ou senha incorretos", 401, data);
  }
  if (res.status === 204) return undefined as T;
  const raw = await res.text();
  let data: { error?: string } & Record<string, unknown> = {};
  let isJson = true;
  if (raw.trim()) {
    try {
      data = JSON.parse(raw);
    } catch {
      isJson = false;
    }
  }
  if (!res.ok) {
    // `status` permite à UI/React Query distinguir 4xx (não adianta repetir) de 5xx/rede (vale tentar de novo).
    throw new ApiError(data?.error ?? (res.statusText || "Erro ao falar com o servidor"), res.status, isJson ? data : undefined);
  }
  // 200 que não é JSON (ex.: rewrite do SPA devolvendo index.html quando a API está fora do ar) é erro,
  // não "sucesso vazio": antes virava `{}` e quebrava as telas depois com TypeError.
  if (!isJson) throw new Error("O servidor não respondeu como esperado. Tente novamente em instantes.");
  return data as T;
}

export type AuthProfileBarbershop = {
  id: string;
  name: string;
  slug?: string;
  billing_plan: string;
};

export type AuthProfile = {
  id: string;
  email: string;
  full_name?: string;
  barbershop_id: string;
  role: string;
  must_change_password?: boolean;
  billing_plan?: BillingPlan;
  barbershops?: AuthProfileBarbershop[];
};

/**
 * Normaliza o perfil vindo da API ou de `localStorage` para que o modal de troca de senha
 * só apareça quando o backend realmente exigir (evita `!!"false"` truthy e strings legadas).
 */
export function normalizeAuthProfile<T extends AuthProfile>(raw: T): T {
  const v: unknown = raw.must_change_password;
  const must_change_password =
    v === true || v === "true" || v === 1 || v === "1";
  return { ...raw, must_change_password };
}

export type BillingPlan = "essential" | "pro" | "premium";

export const billingApi = {
  createCheckout: (body: { barbershop_name: string; cnpj?: string; phone: string; email: string; contact_name?: string; plan?: BillingPlan; extra_numbers?: number; whatsapp_risk_accepted?: boolean; whatsapp_risk_notice_version?: string; attribution?: Record<string, string>; utm?: Record<string, string>; marketing_consent?: boolean; marketing_consent_notice_version?: string; marketing_consent_at?: string }) =>
    api<{ url: string }>("/api/billing/checkout", { method: "POST", body: JSON.stringify(body) }),
  createEmbeddedCheckout: (body: { barbershop_name: string; cnpj?: string; phone: string; email: string; contact_name?: string; plan: BillingPlan; extra_numbers?: number; whatsapp_risk_accepted?: boolean; whatsapp_risk_notice_version?: string; attribution?: Record<string, string>; marketing_consent?: boolean; marketing_consent_notice_version?: string; marketing_consent_at?: string }) =>
    api<{ client_secret: string }>("/api/billing/checkout_embedded", { method: "POST", body: JSON.stringify(body) }),
  getSession: (sessionId: string) =>
    api<{ email: string; barbershop_name?: string; token?: string; message?: string }>(
      `/api/billing/session?session_id=${encodeURIComponent(sessionId)}`
    ),
  /** Create Stripe Customer Portal session (manage subscription, add-ons). Returns URL to open. */
  createPortalSession: () =>
    api<{ url: string }>("/api/billing/portal", { method: "POST" }),
  /** Create Stripe Checkout (payment) for follow-up credits. Returns URL to open. */
  creditsCheckout: (quantity: number) =>
    api<{ url: string }>("/api/billing/credits_checkout", {
      method: "POST",
      body: JSON.stringify({ quantity }),
    }),
};

export const authApi = {
  me: () =>
    api<AuthProfile>("/api/auth/me", { cache: "no-store" }),
  changePassword: (body: { current_password: string; new_password: string }) =>
    api<void>("/api/auth/password", { method: "PATCH", body: JSON.stringify(body) }),
  setFirstPassword: (newPassword: string) =>
    api<void>("/api/auth/first-password", { method: "POST", body: JSON.stringify({ new_password: newPassword }) }),
  login: (email: string, password: string) =>
    api<{ token: string; profile: AuthProfile; /** Mesmo payload de GET /api/auth/me (backends novos). */ me?: AuthProfile }>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) }
    ),
  register: (body: { email: string; password: string; full_name?: string; barbershop_id?: string }) =>
    api<{ token: string; profile: AuthProfile }>("/api/auth/register", { method: "POST", body: JSON.stringify(body) }),
  switchBarbershop: (barbershopId: string) =>
    api<{ token: string; barbershop_id: string }>("/api/auth/switch-barbershop", {
      method: "POST",
      body: JSON.stringify({ barbershop_id: barbershopId }),
    }),
  forgotPassword: (email: string) =>
    api<void>("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, newPassword: string) =>
    api<void>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, new_password: newPassword }),
    }),
  /**
   * Pede um código OTP. WhatsApp (principal): informe `phone` (número vinculado à conta).
   * E-mail (secundário): informe `email` com channel "email". Devolve o canal usado e um destino mascarado.
   */
  requestOtp: (identifier: OtpIdentifier, channel: OtpChannel) =>
    api<{ sent: boolean; channel: OtpChannel; destination_mask: string | null }>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ ...identifier, channel }),
    }),
  /** Verifica o código OTP e define a nova senha (pelo número vinculado ou pelo e-mail). */
  verifyOtp: (identifier: OtpIdentifier, code: string, newPassword: string) =>
    api<void>("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ ...identifier, code, new_password: newPassword }),
    }),
};

/** Identificador da conta na recuperação: número de WhatsApp vinculado (principal) ou e-mail (secundário). */
export type OtpIdentifier = { phone: string; email?: never } | { email: string; phone?: never };

export type OtpChannel = "whatsapp" | "email";

export type DeleteBarbershopResponse = { deleted: true; redirect: "login" } | { deleted: true; switch_to: string };
export type DeleteAccountResponse = { deleted: true; redirect: "login" };

export const accountApi = {
  deleteBarbershop: () =>
    api<DeleteBarbershopResponse>("/api/account/barbershop", { method: "DELETE" }),
  deleteAccount: () =>
    api<DeleteAccountResponse>("/api/account", { method: "DELETE" }),
};

export type UnavailabilityInterval = {
  start: string;
  end: string;
  reason?: string;
};

export type BusinessHoursDay =
  | { start: string; end: string; unavailability_intervals?: UnavailabilityInterval[] }
  | null;
export type BusinessHours = {
  monday?: BusinessHoursDay;
  tuesday?: BusinessHoursDay;
  wednesday?: BusinessHoursDay;
  thursday?: BusinessHoursDay;
  friday?: BusinessHoursDay;
  saturday?: BusinessHoursDay;
  sunday?: BusinessHoursDay;
};

const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  monday: { start: "09:00", end: "19:00" },
  tuesday: { start: "09:00", end: "19:00" },
  wednesday: { start: "09:00", end: "19:00" },
  thursday: { start: "09:00", end: "19:00" },
  friday: { start: "09:00", end: "19:00" },
  saturday: { start: "09:00", end: "18:00" },
  sunday: null,
};

export function getDefaultBusinessHours(): BusinessHours {
  return { ...DEFAULT_BUSINESS_HOURS };
}

export type BarbershopClosure = {
  id: string;
  barbershop_id: string;
  closure_date: string;
  status: "closed" | "open_partial";
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
  unavailability_intervals?: UnavailabilityInterval[];
  created_at: string;
  updated_at: string;
};

export type OnboardingWeekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
export type OnboardingStage = "whatsapp" | "barbers" | "services" | "hours" | "review" | "done";
export type OnboardingDraft = {
  whatsapp?: string;
  barbers: string[];
  services: { name: string; price: number; duration_minutes: number }[];
  hours?: { days: OnboardingWeekday[]; start: string; end: string };
};
export type OnboardingChatMessage = { role: "user" | "assistant"; content: string };

export type OnboardingChatResponse = {
  reply: string;
  draft: OnboardingDraft;
  stage: OnboardingStage;
  quickReplies?: string[];
  mode: "llm" | "guided";
};

export const onboardingApi = {
  aiChat: (body: {
    message: string;
    draft?: OnboardingDraft;
    stage?: OnboardingStage;
    /** Últimas mensagens da conversa (até 12), sem a mensagem atual. */
    history?: OnboardingChatMessage[];
  }) =>
    api<OnboardingChatResponse>("/api/onboarding/ai-chat", { method: "POST", body: JSON.stringify(body) }),
  applyAiDraft: (draft: OnboardingDraft) =>
    api<{ ok: true; created: { barbers: number; services: number }; next: "connect_whatsapp" }>(
      "/api/onboarding/ai-chat/apply",
      { method: "POST", body: JSON.stringify({ draft }) },
    ),
};

export const barbershopsApi = {
  get: () =>
    api<{
      id: string;
      name: string;
      phone?: string;
      email?: string;
      address?: string;
      latitude?: number | null;
      longitude?: number | null;
      pix_key?: string | null;
      business_hours?: BusinessHours;
      slug?: string;
    }>("/api/barbershops"),
  createBranch: (body: { name: string; slug?: string }) =>
    api<{ id: string; name: string; slug: string; created_at: string; updated_at: string }>("/api/barbershops", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  patch: (body: {
    name?: string;
    phone?: string;
    email?: string;
    address?: string;
    latitude?: number | null;
    longitude?: number | null;
    pix_key?: string | null;
    business_hours?: BusinessHours;
    slug?: string;
  }) => api("/api/barbershops", { method: "PATCH", body: JSON.stringify(body) }),
  closures: {
    list: () => api<BarbershopClosure[]>("/api/barbershops/closures"),
    create: (body: {
      closure_date: string;
      status: "closed" | "open_partial";
      start_time?: string;
      end_time?: string;
      reason?: string;
      unavailability_intervals?: UnavailabilityInterval[];
    }) =>
      api("/api/barbershops/closures", {
        method: "POST",
        body: JSON.stringify(body),
      }) as Promise<BarbershopClosure>,
    get: (id: string) =>
      api<BarbershopClosure>(`/api/barbershops/closures/${id}`),
    update: (
      id: string,
      body: {
        status?: "closed" | "open_partial";
        start_time?: string | null;
        end_time?: string | null;
        reason?: string | null;
        unavailability_intervals?: UnavailabilityInterval[];
      }
    ) =>
      api(`/api/barbershops/closures/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }) as Promise<BarbershopClosure>,
    delete: (id: string) =>
      api(`/api/barbershops/closures/${id}`, { method: "DELETE" }),
  },
};

export type BarberListItem = {
  id: string;
  barbershop_id?: string;
  barbershop_name?: string;
  name: string;
  phone?: string;
  email?: string;
  status: string;
  commission_percentage: number;
  schedule?: unknown;
  photo_url?: string | null;
};

/** Corpo aceito por POST /api/{clients|barbers}/:id/photo. */
export type PhotoUploadBody = {
  image_base64: string;
  content_type?: "image/jpeg" | "image/png" | "image/webp";
};

export const barbersApi = {
  list: () => {
    const q = new URLSearchParams();
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    const qs = q.toString();
    return api<BarberListItem[]>(qs ? `/api/barbers?${qs}` : "/api/barbers");
  },
  get: (id: string) => api(`/api/barbers/${id}`),
  create: (body: { name: string; phone?: string; email?: string; status?: string; commission_percentage?: number; schedule?: unknown; barbershop_id?: string }) =>
    api("/api/barbers", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: Record<string, unknown>) =>
    api(`/api/barbers/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  delete: (id: string) => api(`/api/barbers/${id}`, { method: "DELETE" }),
  uploadPhoto: (id: string, body: PhotoUploadBody) =>
    api<{ photo_url: string }>(`/api/barbers/${id}/photo`, {
      method: "POST",
      body: JSON.stringify(body),
      timeoutMs: 30_000,
    }),
  deletePhoto: (id: string) => api<{ photo_url: null }>(`/api/barbers/${id}/photo`, { method: "DELETE" }),
  syncPhoto: (id: string) =>
    api<{ photo_url: string }>(`/api/barbers/${id}/sync-photo`, { method: "POST", timeoutMs: 30_000 }),
};

export const servicesApi = {
  list: () => {
    const q = new URLSearchParams();
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    const qs = q.toString();
    return api<
      Array<{
        id: string;
        barbershop_id?: string;
        barbershop_name?: string;
        name: string;
        description?: string;
        price: number;
        duration_minutes: number;
        commission_percentage?: number;
        category: string;
        is_active: boolean;
        points_to_earn?: number;
        points_to_redeem?: number | null;
      }>
    >(qs ? `/api/services?${qs}` : "/api/services");
  },
  get: (id: string) => api(`/api/services/${id}`),
  create: (body: {
    name: string;
    description?: string;
    price: number;
    duration_minutes?: number;
    category?: string;
    is_active?: boolean;
    points_to_earn?: number;
    points_to_redeem?: number | null;
    barbershop_id?: string;
  }) => api("/api/services", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: Record<string, unknown>) =>
    api(`/api/services/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  delete: (id: string) => api(`/api/services/${id}`, { method: "DELETE" }),
};

export type LoyaltyRewardType = "service_free" | "discount_percent" | "discount_fixed" | "custom";
export type LoyaltyGrantStatus = "available" | "redeemed" | "expired" | "canceled";

export type LoyaltyStats = {
  clients_with_points: number;
  points_distributed_this_month: number;
  redemptions_this_month: number;
  service_redemptions_this_month: number;
  redeemed_grants_this_month: number;
  active_rewards_count: number;
  total_rewards_count: number;
  available_grants_count: number;
  total_grants_count: number;
};

export type LoyaltyServiceReward = { id: string; name: string; points_to_redeem: number };

export type LoyaltyReward = {
  id: string;
  barbershop_id: string;
  name: string;
  description: string | null;
  points_required: number | null;
  reward_type: LoyaltyRewardType;
  discount_value: number | null;
  service_id: string | null;
  service_name: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  total_grants: number;
  available_grants: number;
  redeemed_grants: number;
};

export type LoyaltyRewardPayload = {
  name: string;
  description?: string | null;
  points_required?: number | null;
  reward_type?: LoyaltyRewardType;
  discount_value?: number | null;
  service_id?: string | null;
  active?: boolean;
};

export type LoyaltyGrant = {
  id: string;
  barbershop_id: string;
  client_id: string;
  client_name: string;
  client_phone: string;
  reward_id: string | null;
  reward_name: string;
  reward_type: LoyaltyRewardType;
  discount_value: number | null;
  service_id: string | null;
  service_name: string | null;
  points_spent: number;
  status: LoyaltyGrantStatus;
  source: "manual" | "automatic";
  notes: string | null;
  granted_by: string | null;
  granted_at: string;
  redeemed_at: string | null;
  expires_at: string | null;
};

export type LoyaltyGrantPayload = {
  client_id: string;
  reward_id?: string | null;
  reward_name?: string;
  reward_type?: LoyaltyRewardType;
  discount_value?: number | null;
  service_id?: string | null;
  source?: "manual" | "automatic";
  notes?: string | null;
  expires_at?: string | null;
  deduct_points?: boolean;
};

export type LoyaltyRankingEntry = { id: string; name: string; phone: string; loyalty_points: number };

export type LoyaltyServiceRedemption = {
  id: string;
  client_id: string;
  service_id: string;
  points_spent: number;
  redeemed_at: string;
  client_name: string;
  service_name: string;
};

export const loyaltyApi = {
  stats: () => api<LoyaltyStats>("/api/loyalty/stats"),
  serviceRewards: () => api<LoyaltyServiceReward[]>("/api/loyalty/service-rewards"),
  rewards: (params?: { active?: boolean }) => {
    const q = params?.active != null ? `?active=${params.active}` : "";
    return api<LoyaltyReward[]>(`/api/loyalty/rewards${q}`);
  },
  createReward: (body: LoyaltyRewardPayload) =>
    api<LoyaltyReward>("/api/loyalty/rewards", { method: "POST", body: JSON.stringify(body) }),
  updateReward: (id: string, body: Partial<LoyaltyRewardPayload>) =>
    api<LoyaltyReward>(`/api/loyalty/rewards/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteReward: (id: string) =>
    api<{ deleted: boolean; id: string }>(`/api/loyalty/rewards/${id}`, { method: "DELETE" }),
  grants: (params?: {
    client_id?: string;
    status?: LoyaltyGrantStatus;
    reward_id?: string;
    search?: string;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.client_id) q.set("client_id", params.client_id);
    if (params?.status) q.set("status", params.status);
    if (params?.reward_id) q.set("reward_id", params.reward_id);
    if (params?.search) q.set("search", params.search);
    if (params?.limit != null) q.set("limit", String(params.limit));
    const qs = q.toString();
    return api<LoyaltyGrant[]>(qs ? `/api/loyalty/grants?${qs}` : "/api/loyalty/grants");
  },
  createGrant: (body: LoyaltyGrantPayload) =>
    api<LoyaltyGrant>("/api/loyalty/grants", { method: "POST", body: JSON.stringify(body) }),
  redeemGrant: (id: string) => api<LoyaltyGrant>(`/api/loyalty/grants/${id}/redeem`, { method: "PATCH" }),
  cancelGrant: (id: string) => api<LoyaltyGrant>(`/api/loyalty/grants/${id}/cancel`, { method: "PATCH" }),
  ranking: (limit?: number) => {
    const q = limit != null ? `?limit=${limit}` : "";
    return api<LoyaltyRankingEntry[]>(`/api/loyalty/ranking${q}`);
  },
  redeem: (body: { client_id: string; service_id: string }) =>
    api<LoyaltyServiceRedemption>("/api/loyalty/redeem", { method: "POST", body: JSON.stringify(body) }),
  redemptions: (limit?: number) => {
    const q = limit != null ? `?limit=${limit}` : "";
    return api<LoyaltyServiceRedemption[]>(`/api/loyalty/redemptions${q}`);
  },
};

export type ClientMemory = {
  id: string;
  client_id: string;
  barbershop_id: string;
  preferred_services: string[] | null;
  preferred_services_conf: number;
  preferred_barber_id: string | null;
  preferred_barber_name?: string | null;
  preferred_barber_conf: number;
  preferred_days: number[] | null;
  preferred_days_conf: number;
  preferred_time_start: string | null;
  preferred_time_end: string | null;
  preferred_time_conf: number;
  last_completed_services: string[] | null;
  last_completed_at: string | null;
  communication_style: "formal" | "informal" | "direct" | "chatty" | "unknown";
  communication_style_conf: number;
  reactivation_status: "active" | "at_risk" | "churned" | "returning" | "unknown";
  payment_pending: boolean;
  payment_pending_amount: number | null;
  last_no_show_at: string | null;
  no_show_count: number;
  notes_safe: string | null;
  overall_confidence: number;
  created_at: string;
  updated_at: string;
};

export type Client = {
  id: string;
  barbershop_id?: string;
  barbershop_name?: string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  photo_url?: string | null;
  whatsapp_contact_name?: string | null;
  name_confirmed?: boolean;
  total_visits: number;
  total_spent: number;
  loyalty_points: number;
  created_at?: string;
  updated_at?: string;
  // Enriched fields (from JOIN in GET /api/clients)
  last_appointment_at?: string | null;
  last_appointment_status?: string | null;
  no_show_count?: number;
  reactivation_status?: "active" | "at_risk" | "churned" | "returning" | "unknown";
  preferred_services?: string[] | null;
  memory_confidence?: number | null;
};

export type ClientAppointment = {
  id: string;
  barbershop_id: string;
  barber_id: string | null;
  barber_name: string | null;
  barber_photo_url?: string | null;
  scheduled_date: string;
  scheduled_time: string;
  status: string;
  price: number;
  duration_minutes: number | null;
  notes: string | null;
  created_at: string;
  service_names: string[];
};

export const clientsApi = {
  list: (params?: { search?: string; reactivation_status?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set("search", params.search);
    if (params?.reactivation_status) q.set("reactivation_status", params.reactivation_status);
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    const qs = q.toString();
    return api<Client[]>(qs ? `/api/clients?${qs}` : "/api/clients");
  },
  get: (id: string) => api<Client>(`/api/clients/${id}`),
  create: (body: { name: string; phone: string; email?: string; notes?: string; photo_url?: string | null; barbershop_id?: string }) =>
    api<Client>("/api/clients", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: Record<string, unknown>) =>
    api<Client>(`/api/clients/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  delete: (id: string) => api(`/api/clients/${id}`, { method: "DELETE" }),
  getAppointments: (id: string) => api<ClientAppointment[]>(`/api/clients/${id}/appointments`),
  getMemory: (id: string) => api<ClientMemory | null>(`/api/clients/${id}/memory`),
  updateMemory: (id: string, body: { notes_safe: string | null }) =>
    api<ClientMemory>(`/api/clients/${id}/memory`, { method: "PATCH", body: JSON.stringify(body) }),
  getMemoryByPhone: (phone: string) => api<ClientMemory | null>(`/api/clients/by-phone/${encodeURIComponent(phone)}/memory`),
  uploadPhoto: (id: string, body: PhotoUploadBody) =>
    api<{ photo_url: string }>(`/api/clients/${id}/photo`, {
      method: "POST",
      body: JSON.stringify(body),
      timeoutMs: 30_000,
    }),
  deletePhoto: (id: string) => api<{ photo_url: null }>(`/api/clients/${id}/photo`, { method: "DELETE" }),
};

export type ApiKeyItem = { id: string; name: string; last_used_at: string | null; created_at: string; revoked: boolean };
export type ScheduledMessagesSummary = { queued: number; sent: number; failed: number; skipped: number };

export type N8nWebhookSettings = { n8n_chat_webhook_url: string | null };

export const integrationsApi = {
  listApiKeys: () => api<ApiKeyItem[]>("/api/integrations/api-keys"),
  getN8nWebhook: () => api<N8nWebhookSettings>("/api/integrations/n8n-webhook"),
  updateN8nWebhook: (n8n_chat_webhook_url: string | null) =>
    api<N8nWebhookSettings>("/api/integrations/n8n-webhook", {
      method: "PATCH",
      body: JSON.stringify({ n8n_chat_webhook_url }),
    }),
  createApiKey: (name: string) =>
    api<{ id: string; name: string; created_at: string; api_key: string }>("/api/integrations/api-keys", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  revokeApiKey: (id: string) => api<void>(`/api/integrations/api-keys/${id}`, { method: "DELETE" }),
  getScheduledMessagesSummary: () =>
    api<ScheduledMessagesSummary>("/api/integrations/automations/scheduled-messages/summary"),
  listScheduledMessages: (params?: { type?: string | string[]; status?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.type) {
      const types = Array.isArray(params.type) ? params.type : [params.type];
      types.forEach((t) => q.append("type", t));
    }
    if (params?.status) q.set("status", params.status);
    if (params?.limit != null) q.set("limit", String(params.limit));
    const qs = q.toString();
    return api<Array<{
      id: string;
      type: string;
      to_phone: string;
      status: string;
      run_after: string;
      last_error?: string;
      created_at: string;
      client_id?: string | null;
      client_name?: string;
      client_photo_url?: string | null;
      service_names?: string;
      appt_date?: string;
      appt_time?: string;
    }>>(`/api/integrations/automations/scheduled-messages${qs ? `?${qs}` : ""}`);
  },
  skipScheduledMessage: (id: string) =>
    api<{ ok: boolean; id: string }>(`/api/integrations/automations/scheduled-messages/${id}/skip`, {
      method: "PATCH",
    }),
  dispatchNowScheduledMessage: (id: string) =>
    api<{ ok: boolean; id: string }>(`/api/integrations/automations/scheduled-messages/${id}/dispatch-now`, {
      method: "POST",
    }),
  followup: {
    getEligible: (params?: { days?: number; limit?: number; search?: string; all?: boolean }) => {
      const q = new URLSearchParams();
      if (params?.all) q.set("all", "1");
      else if (params?.days != null) q.set("days", String(params.days));
      if (params?.limit != null) q.set("limit", String(params.limit));
      if (params?.search) q.set("search", params.search);
      const qs = q.toString();
      return api<Array<{
        id: string;
        name?: string;
        phone: string;
        last_activity: string;
        source: "appointment" | "whatsapp";
      }>>(`/api/integrations/automations/followup/eligible${qs ? `?${qs}` : ""}`);
    },
    getCredits: () =>
      api<{ balance: number; credit_type: string }>("/api/integrations/automations/followup/credits"),
    dispatch: (body: { client_ids: string[]; days?: number }) =>
      api<{
        enqueued: number;
        skipped_dedupe: number;
        skipped_opt_out: number;
        credits_remaining: number;
      }>("/api/integrations/automations/followup/dispatch", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },
};

export type WhatsAppConnection = {
  connected: boolean;
  status: string;
  provider?: string;
  whatsapp_phone?: string;
  connected_at?: string;
  last_error?: string;
  /** ISO date when IA pause ends (handoff). */
  ai_paused_until?: string;
  /** 'auto' | 'manual' when paused. */
  ai_paused_by?: string;
};

/** Regra customizada da barbearia: instruções estruturadas que entram no prompt do agente. */
export type CustomRule = {
  id: string;
  title: string;
  enabled: boolean;
  priority: number;
  when?: { intents?: string[]; keywords?: string[]; stages?: string[] };
  do: string[];
  dont?: string[];
  examples?: Array<{ user: string; assistant: string }>;
};

export type AgentProfile = {
  tonePreset?: string;
  emojiLevel?: "none" | "low" | "medium";
  slangLevel?: "low" | "medium" | "high";
  verbosity?: "short" | "normal";
  salesStyle?: "soft" | "direct";
  hardRules?: Record<string, unknown>;
  customRules?: CustomRule[];
  displayName?: string;
  nickname?: string;
  role?: string;
  signMessages?: boolean;
  signatureStyle?: "short" | "full";
};

export type PhoneAccessMode = "all" | "allowlist" | "blocklist";

export type AiSettings = {
  enabled: boolean;
  timezone: string;
  model: string;
  model_premium?: string | null;
  temperature: number;
  system_prompt_override?: string | null;
  agent_profile?: AgentProfile | Record<string, unknown>;
  additional_instructions?: string | null;
  active_prompt_version_id?: string | null;
  max_output_tokens?: number | null;
  typing_simulation?: {
    enabled?: boolean;
    baseDelayMs?: number;
    msPerChar?: number;
    jitterMs?: number;
  } | null;
  /** Quem a IA pode atender: todos, só os permitidos ou todos menos os bloqueados. */
  phone_access_mode?: PhoneAccessMode;
  /** Somente dígitos com DDI (ex.: 5545999999999). */
  allowed_phones?: string[];
  blocked_phones?: string[];
  updated_at: string;
};

export type AiPromptVersion = {
  id: string;
  status: string;
  created_at: string;
  settings_snapshot?: Record<string, unknown>;
  knowledge_snapshot?: { document_ids?: string[]; source_ids?: string[] };
};

export type WhatsAppInboxConversation = {
  id: string;
  client_name?: string;
  client_phone?: string;
  external_thread_id: string;
  last_message_at?: string;
  last_message?: {
    role: "user" | "assistant" | "tool";
    content: string;
    created_at: string;
  };
  paused_until?: string | null;
  paused_by?: string | null;
  /** Teto de IA nesta conversa no mês atual (ai_hard_cap_notices). */
  ia_paused_by_limit?: boolean;
};

export type WhatsAppInboxMessage = {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  created_at: string;
  tool_name?: string | null;
  provider_message_id?: string | null;
  delivery_status?: string | null;
  delivered_at?: string | null;
};

export type WhatsappUsage = {
  used: number;
  limit: number;
  softExceeded: boolean;
  hardExceeded: boolean;
  billingPlan: string;
  thresholdPct: number;
  thresholdExceeded: boolean;
};

export const whatsappApi = {
  syncContactPhoto: (phone: string) =>
    api<{ photo_url: string }>("/api/integrations/whatsapp/contact-photo/sync", {
      method: "POST",
      body: JSON.stringify({ phone }),
    }),
  get: () => api<WhatsAppConnection>("/api/integrations/whatsapp"),
  getNumberMode: () =>
    api<{
      mode: "account_wide" | "per_branch";
      primary_barbershop_id?: string;
      barbershops: Array<{ id: string; name: string }>;
    }>("/api/integrations/whatsapp/number-mode"),
  updateNumberMode: (body: {
    mode: "account_wide" | "per_branch";
    primary_barbershop_id?: string | null;
  }) =>
    api<{ mode: string; primary_barbershop_id?: string }>("/api/integrations/whatsapp/number-mode", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  assume: () =>
    api<{ ok: boolean; message: string }>("/api/integrations/whatsapp/assume", { method: "POST" }),
  resume: () =>
    api<{ ok: boolean; message: string }>("/api/integrations/whatsapp/resume", { method: "POST" }),
  assumeConversation: (conversationId: string) =>
    api<{ ok: boolean; message: string }>(`/api/integrations/whatsapp/conversations/${conversationId}/assume`, {
      method: "POST",
    }),
  resumeConversation: (conversationId: string) =>
    api<{ ok: boolean; message: string }>(`/api/integrations/whatsapp/conversations/${conversationId}/resume`, {
      method: "POST",
    }),
  getUsage: () =>
    api<WhatsappUsage>(
      "/api/integrations/whatsapp/usage"
    ),
  start: (phone?: string) =>
    api<{
      status: string;
      qr?: string;
      pairingCode?: string;
      webhook_set?: boolean;
      webhook_warning?: string;
    }>("/api/integrations/whatsapp/connect", {
      method: "POST",
      body: JSON.stringify(phone != null ? { phone } : {}),
      timeoutMs: 45_000,
    }),
  status: () =>
    api<{ status: string; connected: boolean; qr?: string; pairingCode?: string }>(
      "/api/integrations/whatsapp/status"
    ),
  getConnectivity: () =>
    api<{
      api: string;
      provider?: string;
      reachable?: { ok: boolean; error?: string };
      uazapi?: { ok: boolean; error?: string };
    }>("/api/integrations/whatsapp/connectivity"),
  disconnect: () =>
    api<{ status: string }>("/api/integrations/whatsapp/disconnect", { method: "POST" }),
  sendTest: (params?: { number?: string; text?: string }) =>
    api<{ sent: boolean }>("/api/integrations/whatsapp/send-test", {
      method: "POST",
      body: JSON.stringify(params ?? {}),
    }),
  getAiSettings: () => api<AiSettings>("/api/integrations/whatsapp/ai-settings"),
  updateAiSettings: (body: Partial<AiSettings> & { agent_profile?: AgentProfile | null; additional_instructions?: string | null }) =>
    api<AiSettings>("/api/integrations/whatsapp/ai-settings", { method: "PUT", body: JSON.stringify(body) }),
  publishAiSettings: () =>
    api<{ version_id: string; status: string }>("/api/integrations/whatsapp/ai-settings/publish", { method: "POST" }),
  listAiVersions: () =>
    api<{ versions: AiPromptVersion[] }>("/api/integrations/whatsapp/ai-settings/versions"),
  getCompiledPrompt: () =>
    api<{
      compiled_prompt: string;
      compiled_prompt_preview: string;
      active_prompt_version_id: string | null;
      sections: {
        base: string;
        style: string | null;
        customRules: string | null;
        additionalInstructions: string | null;
        guardrails: string;
      };
      section_lengths: Record<string, number>;
    }>("/api/integrations/whatsapp/ai-prompt/compiled"),
  /** Indica se a Lambda da API tem OPENAI_API_KEY (sandbox/diagnóstico usam esta instância). */
  getOpenaiStatus: () => api<{ configured: boolean }>("/api/integrations/whatsapp/openai-status"),
  rollbackAiSettings: (versionId: string) =>
    api<{ version_id: string; status: string }>("/api/integrations/whatsapp/ai-settings/rollback", {
      method: "POST",
      body: JSON.stringify({ version_id: versionId }),
    }),
  simulateAiChat: (params: {
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    draft_profile?: Record<string, unknown> | null;
    draft_additional_instructions?: string | null;
    debug?: boolean;
  }) =>
    api<{
      reply: string;
      violations: string[];
      usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      debug?: { applied_rule_titles: string[] };
    }>(
      "/api/integrations/whatsapp/ai-simulate",
      { method: "POST", body: JSON.stringify(params) }
    ),
  simulateAiSuite: (params: {
    scenarios: Array<{
      id: string;
      label: string;
      messages: Array<{ role: "user" | "assistant"; content: string }>;
      expected?: { violationsMax?: number; mustContain?: string[]; mustNotContain?: string[] };
    }>;
    draft_profile?: Record<string, unknown> | null;
    draft_additional_instructions?: string | null;
  }) =>
    api<{
      results: Array<{
        scenario_id: string;
        label: string;
        reply: string;
        violations: string[];
        passed: boolean;
        checks?: { violationsMax?: boolean; mustContain?: boolean; mustNotContain?: boolean };
      }>;
      all_passed: boolean;
    }>("/api/integrations/whatsapp/ai-simulate-suite", {
      method: "POST",
      body: JSON.stringify(params),
    }),
  analyzeChat: (params: { chat_text: string; objectives?: string[] }) =>
    api<{
      recommended_profile_patch?: Record<string, unknown>;
      recommended_additional_instructions_patch?: string | null;
      risk_notes: string[];
      expected_outcomes: string[];
      current_profile: AgentProfile;
    }>("/api/integrations/whatsapp/ai-analyze-chat", { method: "POST", body: JSON.stringify(params) }),
  diagnosticChat: (params: {
    messages: Array<{ role: "user" | "assistant"; content: string }>;
    objectives?: string[];
    attachments?: Array<{ name: string; mime_type?: string; text: string }>;
  }) =>
    api<{
      reply: string;
      recommended_profile_patch?: Record<string, unknown>;
      recommended_additional_instructions_patch?: string | null;
      recommended_custom_rules_patch?: {
        add?: CustomRule[];
        update?: Array<{ id: string; patch: Partial<CustomRule> }>;
        disable?: string[];
      };
      risk_notes: string[];
      expected_outcomes: string[];
      current_profile?: AgentProfile;
    }>("/api/integrations/whatsapp/ai-diagnostic-chat", {
      method: "POST",
      body: JSON.stringify(params),
    }),
  getAiHealth: () =>
    api<{
      period_days: number;
      total_messages: number;
      messages_with_violations: number;
      by_violation: Record<string, number>;
      last_24h: { total: number; with_violations: number };
      regression_detected: boolean;
    }>("/api/integrations/whatsapp/ai-health"),
  diagnoseIncident: (params: {
    incident_type: string;
    manager_note?: string;
    conversation_id?: string;
    sandbox_conversation_id?: string;
    prompt_version_id?: string | null;
    settings_snapshot: { agent_profile?: Record<string, unknown>; additional_instructions?: string | null };
    transcript: Array<{ role: "user" | "assistant"; content: string }>;
    tool_trace?: Array<{ name: string; args?: Record<string, unknown>; result?: unknown }>;
  }) =>
    api<{
      summary: string;
      question_to_confirm: string;
      recommended_profile_patch?: Record<string, unknown>;
      recommended_additional_instructions_patch?: string | null;
      recommended_custom_rules_patch?: {
        add?: CustomRule[];
        update?: Array<{ id: string; patch: Partial<CustomRule> }>;
        disable?: string[];
      };
      suite_scenarios_to_run?: string[];
      risk_notes: string[];
    }>("/api/integrations/whatsapp/ai-incidents/diagnose", {
      method: "POST",
      body: JSON.stringify(params),
    }),
  saveIncident: (params: {
    incident_type: string;
    severity?: "critical" | "medium" | "light";
    manager_note?: string;
    conversation_id?: string;
    transcript: Array<{ role: "user" | "assistant"; content: string }>;
    settings_snapshot?: { agent_profile?: Record<string, unknown>; additional_instructions?: string | null };
    diagnosis_result?: Record<string, unknown>;
  }) =>
    api<{
      id: string;
      severity: "critical" | "medium" | "light";
      benchmark_scenario_draft: Record<string, unknown>;
    }>("/api/integrations/whatsapp/ai-incidents/save", {
      method: "POST",
      body: JSON.stringify(params),
    }),
  listConversations: (params?: { limit?: number; search?: string; status?: "ai" | "manual"; updated_since?: string; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.limit != null) q.set("limit", String(params.limit));
    if (params?.search) q.set("search", params.search);
    if (params?.status) q.set("status", params.status);
    if (params?.updated_since) q.set("updated_since", params.updated_since);
    if (params?.offset != null) q.set("offset", String(params.offset));
    const qs = q.toString();
    return api<{ conversations: WhatsAppInboxConversation[] }>(
      `/api/integrations/whatsapp/conversations${qs ? `?${qs}` : ""}`
    );
  },
  getConversationMessages: (conversationId: string, params?: { limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.limit != null) q.set("limit", String(params.limit));
    if (params?.offset != null) q.set("offset", String(params.offset));
    const qs = q.toString();
    return api<{ messages: WhatsAppInboxMessage[] }>(
      `/api/integrations/whatsapp/conversations/${conversationId}/messages${qs ? `?${qs}` : ""}`
    );
  },
  syncConversationMessages: (conversationId: string) =>
    api<{ inserted: number; last_synced_at: string }>(
      `/api/integrations/whatsapp/conversations/${conversationId}/sync`,
      { method: "POST" }
    ),
  sendConversationMessage: (conversationId: string, text: string) =>
    api<{ ok: boolean; message_id: string }>(
      `/api/integrations/whatsapp/conversations/${conversationId}/send-manual`,
      { method: "POST", body: JSON.stringify({ text }) }
    ),
  getConversationContact: (conversationId: string) =>
    api<{
      contact: { id: string; name?: string; phone?: string; notes?: string } | null;
      fallback_phone?: string;
    }>(`/api/integrations/whatsapp/conversations/${conversationId}/contact`),
  patchConversationContact: (
    conversationId: string,
    body: { name?: string; phone?: string; notes?: string }
  ) =>
    api<{
      contact?: { id: string; name?: string; phone?: string; notes?: string };
    }>(`/api/integrations/whatsapp/conversations/${conversationId}/contact`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  startConversation: (params: { client_id?: string; phone?: string }) =>
    api<{ conversation_id: string; created: boolean; external_thread_id: string }>(
      "/api/integrations/whatsapp/conversations/start",
      { method: "POST", body: JSON.stringify(params) }
    ),
  deleteConversation: (conversationId: string) =>
    api<{ ok: boolean }>(`/api/integrations/whatsapp/conversations/${conversationId}`, {
      method: "DELETE",
    }),
  knowledge: {
    getConfig: () =>
      api<{ storage_configured: boolean }>("/api/integrations/whatsapp/knowledge/config"),
    listSources: () =>
      api<Array<{ id: string; name: string; enabled: boolean; created_at: string; updated_at: string }>>(
        "/api/integrations/whatsapp/knowledge/sources"
      ),
    createSource: (name: string) =>
      api<{ id: string; name: string; enabled: boolean; created_at: string }>(
        "/api/integrations/whatsapp/knowledge/sources",
        { method: "POST", body: JSON.stringify({ name }) }
      ),
    updateSource: (id: string, body: { name?: string; enabled?: boolean }) =>
      api<{ id: string; name: string; enabled: boolean; created_at: string; updated_at: string }>(
        `/api/integrations/whatsapp/knowledge/sources/${id}`,
        { method: "PATCH", body: JSON.stringify(body) }
      ),
    listDocuments: (sourceId?: string) => {
      const q = sourceId ? `?source_id=${encodeURIComponent(sourceId)}` : "";
      return api<Array<{
        id: string;
        barbershop_id: string;
        source_id: string | null;
        title: string;
        original_filename: string;
        mime_type: string;
        size_bytes: number | null;
        status: string;
        last_error: string | null;
        created_at: string;
        updated_at: string;
      }>>(`/api/integrations/whatsapp/knowledge/documents${q}`);
    },
    createDocument: (body: {
      title: string;
      original_filename: string;
      mime_type: string;
      source_id?: string | null;
    }) =>
      api<{
        id: string;
        title: string;
        original_filename: string;
        mime_type: string;
        status: string;
        upload_url: string;
        s3_key: string;
      }>("/api/integrations/whatsapp/knowledge/documents", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    completeDocument: (id: string, body?: { checksum_sha256?: string; size_bytes?: number }) =>
      api<{ id: string; status: string }>(
        `/api/integrations/whatsapp/knowledge/documents/${id}/complete`,
        { method: "POST", body: JSON.stringify(body ?? {}) }
      ),
    deleteDocument: (id: string) =>
      api<void>(`/api/integrations/whatsapp/knowledge/documents/${id}`, { method: "DELETE" }),
  },
};

export const reportsApi = {
  revenueByDay: (params: { from: string; to: string }) => {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    return api<Array<{ date: string; revenue: number; appointments: number }>>(
      `/api/reports/revenue_by_day?${q.toString()}`
    );
  },
  topServices: (params: { from: string; to: string; limit?: number }) => {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (params.limit != null) q.set("limit", String(params.limit));
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    return api<Array<{ service_id: string; service_name: string; count: number; revenue: number }>>(
      `/api/reports/top_services?${q.toString()}`
    );
  },
  mvpMetrics: () => {
    const q = new URLSearchParams();
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    const qs = q.toString();
    return api<{
      noShowRate7d: number;
      noShowRate30d: number;
      reminders: { sent: number; failed: number; skipped: number };
      followUps: { sent: number; failed: number; skipped: number };
    }>(qs ? `/api/reports/mvp-metrics?${qs}` : "/api/reports/mvp-metrics");
  },
  agendaActivity: (limit = 20) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    return api<{
      events: Array<{
        id: string;
        type: string;
        actor: string;
        client_name: string | null;
        client_phone: string | null;
        scheduled_date: string | null;
        scheduled_time: string | null;
        summary: string | null;
        created_at: string;
        conversation_id: string | null;
        barber_name: string | null;
        service_names: string | null;
        last_client_message: string | null;
        wap_contact_name: string | null;
        name_confirmed: boolean | null;
        client_photo_url: string | null;
        barber_photo_url?: string | null;
      }>;
    }>(`/api/reports/agenda-activity?${q.toString()}`);
  },
  commissionsByBarber: (params: { from: string; to: string }) => {
    const q = new URLSearchParams({ from: params.from, to: params.to });
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    return api<Array<{ barber_id: string; barber_name: string; barbershop_id?: string; barbershop_name?: string; total_commission: number }>>(
      `/api/reports/commissions_by_barber?${q.toString()}`
    );
  },
};

export const publicApi = {
  getBarbershop: (slug: string) =>
    api<{
      name: string;
      phone?: string;
      email?: string;
      address?: string;
      business_hours?: BusinessHours;
      slug: string;
    }>(`/api/public/${encodeURIComponent(slug)}`),
  getServices: (slug: string) =>
    api<Array<{ id: string; name: string; description?: string; price: number; duration_minutes: number; category: string }>>(
      `/api/public/${encodeURIComponent(slug)}/services`
    ),
  getBarbers: (slug: string) =>
    api<Array<{ id: string; name: string; status: string; photo_url?: string | null; schedule?: Record<string, { start?: string; end?: string } | null> | null }>>(`/api/public/${encodeURIComponent(slug)}/barbers`),
  getAvailability: (slug: string, date: string) =>
    api<Array<{ barber_id: string; scheduled_time: string; duration_minutes: number }>>(
      `/api/public/${encodeURIComponent(slug)}/availability?date=${encodeURIComponent(date)}`
    ),
  createAppointment: (
    slug: string,
    body: {
      service_id?: string;
      service_ids?: string[];
      barber_id: string;
      scheduled_date: string;
      scheduled_time: string;
      client_name: string;
      client_phone: string;
      notes?: string;
    }
  ) =>
    api<{ id: string; scheduled_date: string; scheduled_time: string; status: string; public_token?: string }>(
      `/api/public/${encodeURIComponent(slug)}/appointments`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  getAppointmentByToken: (token: string) =>
    api<PublicAppointment>(`/api/public/appointments/${encodeURIComponent(token)}`),
  cancelAppointmentByToken: (token: string) =>
    api<{ ok: boolean; message: string }>(`/api/public/appointments/${encodeURIComponent(token)}/cancel`, {
      method: "POST",
    }),
  rescheduleAppointmentByToken: (
    token: string,
    body: { scheduled_date: string; scheduled_time: string; barber_id?: string }
  ) =>
    api<PublicAppointment>(`/api/public/appointments/${encodeURIComponent(token)}/reschedule`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export type PublicAppointment = {
  id: string;
  barbershop_id: string;
  barber_id: string;
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes: number;
  status: string;
  barbershop_name: string;
  slug: string | null;
  service_names: string;
  created_at?: string;
};

export type AppointmentListItem = {
  id: string;
  barber_id: string;
  client_id: string;
  service_id: string;
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes: number;
  price: number;
  commission_amount?: number;
  status: string;
  client_name: string;
  client_phone: string;
  client_photo_url?: string | null;
  barber_name: string;
  barber_photo_url?: string | null;
  service_name: string;
  service_ids?: string[];
  service_names?: string[];
  barbershop_id?: string;
  barbershop_name?: string;
  completed_time?: string | null;
  completed_at?: string | null;
};

export const appointmentsApi = {
  list: (params?: { date?: string; from?: string; to?: string; barber_id?: string; status?: string; search?: string; limit?: number; offset?: number }) => {
    const q = new URLSearchParams();
    if (params?.date) q.set("date", params.date);
    if (params?.from) q.set("from", params.from);
    if (params?.to) q.set("to", params.to);
    if (params?.barber_id) q.set("barber_id", params.barber_id);
    if (params?.status) q.set("status", params.status);
    if (params?.search) q.set("search", params.search);
    if (params?.limit != null) q.set("limit", String(params.limit));
    if (params?.offset != null) q.set("offset", String(params.offset));
    if (getBarbershopScope() === "__all__") q.set("barbershop_id", "__all__");
    const qs = q.toString();
    return api<AppointmentListItem[]>(qs ? `/api/appointments?${qs}` : "/api/appointments");
  },
  create: (body: {
    client_id: string;
    barber_id: string;
    service_id?: string;
    service_ids?: string[];
    scheduled_date: string;
    scheduled_time: string;
    notes?: string;
    barbershop_id?: string;
  }) => api<AppointmentListItem & { service_ids?: string[]; service_names?: string[] }>("/api/appointments", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: {
    status?: string;
    scheduled_date?: string;
    scheduled_time?: string;
    notes?: string;
    price?: number;
    service_ids?: string[];
    completed_time?: string;
  }) => api<AppointmentListItem>(`/api/appointments/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  cancel: (id: string) => api(`/api/appointments/${id}`, { method: "DELETE" }),
};

export type WaitlistEntry = {
  id: string;
  client_id?: string | null;
  client_name: string | null;
  client_photo_url?: string | null;
  barber_photo_url?: string | null;
  client_phone: string;
  desired_date: string;
  desired_time: string | null;
  service_id: string | null;
  barber_id: string | null;
  status: "active" | "notified";
  notes: string | null;
  created_at: string;
  service_name: string | null;
  duration_minutes: number | null;
  barber_name: string | null;
};

export const waitlistApi = {
  list: () => api<WaitlistEntry[]>("/api/waitlist"),
  dispatch: (id: string, barberId: string) =>
    api<{ ok: boolean; message: string; next_slot_in_use: string | null }>(
      `/api/waitlist/${id}/dispatch`,
      { method: "POST", body: JSON.stringify({ barber_id: barberId }) },
    ),
};

export type ReactivationSuggestion = {
  client_id: string;
  name: string | null;
  phone: string;
  reason: "waitlist_missed" | "no_visit" | "birthday" | "talked_without_booking";
  detail: string;
  client_photo_url?: string | null;
};

export type QueuedReactivation = {
  id: string;
  client_id: string | null;
  name: string | null;
  phone: string | null;
  reason: string;
  run_after: string;
  client_photo_url?: string | null;
};

export type DaySummary = {
  by_purpose: {
    lembrete: number;
    fila_espera: number;
    reativacao: number;
    cobranca: number;
    atendimento: number;
    avulsa: number;
    campanha: number;
  };
  unique_clients_today: number;
  insistence_phones: number;
  send_failures_today: number;
  session_connected: boolean;
};

export const intelligenceApi = {
  daySummary: () => api<DaySummary>("/api/intelligence/day-summary"),
};

export const reactivationApi = {
  list: (windowDays?: number) =>
    api<ReactivationSuggestion[]>(
      windowDays != null
        ? `/api/intelligence/reactivation?window_days=${windowDays}`
        : "/api/intelligence/reactivation",
    ),
  queue: (clientIds: string[]) =>
    api<{ queued: number; run_after: string | null }>("/api/intelligence/reactivation/queue", {
      method: "POST",
      body: JSON.stringify({ client_ids: clientIds }),
    }),
  queued: () => api<QueuedReactivation[]>("/api/intelligence/reactivation/queue"),
  remove: (id: string) =>
    api<{ ok: boolean }>(`/api/intelligence/reactivation/queue/${id}/remove`, { method: "POST" }),
};

// ─── Plans API ────────────────────────────────────────────────────────────────

export type BarbershopPlan = {
  id: string;
  name: string;
  description?: string;
  service_ids: string[];
  services_detail: Array<{ id: string; name: string }>;
  price: number;
  billing_cycle: "monthly" | "quarterly" | "yearly";
  max_visits: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type PlanSubscription = {
  id: string;
  status: "active" | "suspended" | "cancelled";
  billing_day: number;
  next_billing_date: string;
  started_at: string;
  cancelled_at: string | null;
  client_id: string;
  client_name: string;
  client_phone: string;
  plan_id: string;
  plan_name: string;
  price: number;
  billing_cycle: "monthly" | "quarterly" | "yearly";
  auto_billing: boolean;
};

export type PlanPaidMethod = "cash" | "pix";

export type PlanCharge = {
  id: string;
  amount: number;
  status: "pending" | "sent" | "paid" | "failed" | "skipped" | "overdue_1" | "overdue_2";
  due_date: string;
  sent_at: string | null;
  paid_at: string | null;
  paid_method: PlanPaidMethod | null;
  created_at: string;
};

export type PlanChargeQueued = {
  id: string;
  kind: "due" | "day10" | "manual";
  run_after: string;
};

export type PlanChargeRow = {
  id: string;
  subscription_id: string;
  amount: number;
  status: "pending" | "sent" | "paid";
  due_date: string;
  sent_at: string | null;
  paid_at: string | null;
  paid_method: PlanPaidMethod | null;
  client_name: string;
  client_phone: string;
  plan_name: string;
  auto_billing: boolean;
  situation: "upcoming" | "due_today" | "overdue" | "paid";
  queued: PlanChargeQueued[];
};

export const plansApi = {
  list: () => api<BarbershopPlan[]>("/api/plans"),
  create: (body: { name: string; description?: string; service_ids?: string[]; price: number; billing_cycle?: string; max_visits?: number | null }) =>
    api<{ id: string }>("/api/plans", { method: "POST", body: JSON.stringify(body) }),
  update: (id: string, body: Partial<{ name: string; description: string; service_ids: string[]; price: number; billing_cycle: string; max_visits: number | null; is_active: boolean }>) =>
    api<{ ok: boolean }>(`/api/plans/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deactivate: (id: string) =>
    api(`/api/plans/${id}`, { method: "DELETE" }),
  subscriptions: {
    list: () => api<PlanSubscription[]>("/api/plans/subscriptions"),
    create: (body: { client_id: string; plan_id: string; billing_day?: number }) =>
      api<{ id: string; next_billing_date: string }>("/api/plans/subscriptions", { method: "POST", body: JSON.stringify(body) }),
    cancel: (id: string) =>
      api<{ ok: boolean }>(`/api/plans/subscriptions/${id}/cancel`, { method: "PUT" }),
    charges: (id: string) =>
      api<PlanCharge[]>(`/api/plans/subscriptions/${id}/charges`),
    setAutoBilling: (id: string, enabled: boolean) =>
      api<{ ok: boolean; auto_billing: boolean }>(`/api/plans/subscriptions/${id}/auto-billing`, {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      }),
  },
  charges: {
    list: (status: "open" | "paid" = "open") =>
      api<PlanChargeRow[]>(`/api/plans/charges?status=${status}`),
    send: (id: string) =>
      api<{ ok: boolean; run_after: string; message: string }>(`/api/plans/charges/${id}/send`, { method: "POST" }),
    receive: (id: string, body: { method: PlanPaidMethod; paid_on?: string }) =>
      api<{ ok: boolean }>(`/api/plans/charges/${id}/receive`, { method: "POST", body: JSON.stringify(body) }),
    cancelQueued: (scheduledMessageId: string) =>
      api<{ ok: boolean; id: string }>(`/api/integrations/automations/scheduled-messages/${scheduledMessageId}/skip`, {
        method: "PATCH",
      }),
  },
};

/** Format appointment services for display (e.g. "Corte" or "Corte + Barba") */
export function serviceLabel(serviceNames: string[] | undefined, fallbackName?: string): string {
  if (serviceNames?.length === 0) return fallbackName ?? "";
  if (serviceNames?.length === 1) return serviceNames[0];
  if (serviceNames && serviceNames.length > 1) return `${serviceNames[0]} + ${serviceNames.length - 1}`;
  return fallbackName ?? "";
}
