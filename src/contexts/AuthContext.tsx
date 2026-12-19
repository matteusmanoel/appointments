import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { authApi, normalizeAuthProfile, type BillingPlan, type AuthProfileBarbershop } from "@/lib/api";
import { setToken, clearToken, getToken, setBarbershopScope } from "@/lib/api";

export type Profile = {
  id: string;
  email: string;
  full_name?: string;
  barbershop_id: string;
  role: string;
  must_change_password?: boolean;
  billing_plan?: BillingPlan;
  /** Aviso de cobrança (tolerância ou IA pausada por falta de pagamento). */
  billing_alert?: { level: "grace" | "blocked"; message: string; ends_at: string | null } | null;
  barbershops?: AuthProfileBarbershop[];
};

type AuthState = {
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  /** Set when switchBarbershop fails; clear with clearSwitchError. */
  switchError: string | null;
  /** When "__all__", list APIs request all barbershops in the account. */
  selectedScope: "__all__" | null;
};

const SELECTED_BARBERSHOP_KEY = "selected_barbershop_id";
const SELECTED_SCOPE_KEY = "barbershop_scope";

const initialState: AuthState = { profile: null, loading: true, error: null, switchError: null, selectedScope: null };

const AuthContext = createContext<AuthState & {
  login: (email: string, password: string) => Promise<void>;
  loginWithToken: (token: string, opts?: { skipRefetch?: boolean }) => Promise<void>;
  logout: () => void;
  refetchProfile: () => Promise<void>;
  /** Depois de definir a senha: fecha o modal na hora e ignora um /me antigo que ainda traga a flag. */
  clearMustChangePassword: () => void;
  switchBarbershop: (barbershopId: string) => Promise<void>;
  setSelectedScope: (scope: "__all__" | null) => void;
  switchingBarbershop: boolean;
  clearSwitchError: () => void;
}>(null as unknown as AuthState & { login: () => Promise<void>; loginWithToken: (t: string, o?: { skipRefetch?: boolean }) => Promise<void>; logout: () => void; refetchProfile: () => Promise<void>; clearMustChangePassword: () => void; switchBarbershop: (id: string) => Promise<void>; setSelectedScope: (s: "__all__" | null) => void; switchingBarbershop: boolean; clearSwitchError: () => void });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>(initialState);
  const [switchingBarbershop, setSwitchingBarbershop] = useState(false);
  /** Incrementa a cada /me. Resposta de uma chamada antiga não pode sobrescrever a sessão. */
  const profileRequest = useRef(0);
  /** 204 de first-password é a fonte da verdade até o próximo login. Um GET em cache não reabre o modal. */
  const passwordCleared = useRef(false);

  const applyProfile = useCallback((profile: Profile) => {
    const next = passwordCleared.current ? { ...profile, must_change_password: false } : profile;
    localStorage.setItem("profile", JSON.stringify(next));
    setState((s) => ({ ...s, profile: next, loading: false }));
    return next;
  }, []);

  const refetchProfile = useCallback(async (restoreSelectedBarbershop = false) => {
    const token = getToken();
    if (!token) {
      setState((s) => ({ ...s, profile: null, loading: false }));
      return;
    }
    const requestId = ++profileRequest.current;
    try {
      const raw = normalizeAuthProfile(await authApi.me());
      if (requestId !== profileRequest.current) return;
      const profile = applyProfile(raw);
      if (restoreSelectedBarbershop && profile.barbershops && profile.barbershops.length > 1) {
        const saved = localStorage.getItem(SELECTED_BARBERSHOP_KEY);
        if (saved && profile.barbershops.some((b) => b.id === saved) && saved !== profile.barbershop_id) {
          try {
            const { token } = await authApi.switchBarbershop(saved);
            setToken(token);
            const switched = normalizeAuthProfile(await authApi.me());
            if (requestId !== profileRequest.current) return;
            applyProfile(switched);
          } catch {
            localStorage.removeItem(SELECTED_BARBERSHOP_KEY);
          }
        }
      }
    } catch {
      if (requestId !== profileRequest.current) return;
      clearToken();
      localStorage.removeItem("profile");
      setState((s) => ({ ...s, profile: null, loading: false }));
    }
  }, [applyProfile]);

  const restoredBarbershopRef = useRef(false);

  // Hidratar estado do storage antes do paint para evitar tela branca (Landing/Login retornam null quando loading)
  useLayoutEffect(() => {
    const stored = localStorage.getItem("profile");
    const scopeStored = localStorage.getItem(SELECTED_SCOPE_KEY);
    const selectedScope = scopeStored === "__all__" ? "__all__" : null;
    if (stored) {
      try {
        const profile = normalizeAuthProfile(JSON.parse(stored) as Profile);
        // O flag de senha só vale vindo do /me. localStorage de antes do deploy
        // abria "Altere sua senha" com must_change_password já false no banco.
        setState((s) => ({
          ...s,
          profile: { ...profile, must_change_password: false },
          loading: false,
          selectedScope,
        }));
      } catch {
        setState((s) => ({ ...s, loading: false, selectedScope }));
      }
    } else {
      setState((s) => ({ ...s, loading: false, selectedScope }));
    }
    setBarbershopScope(selectedScope);
  }, []);

  useEffect(() => {
    if (!getToken() || restoredBarbershopRef.current) return;
    restoredBarbershopRef.current = true;
    refetchProfile(true);
  }, [refetchProfile]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const onController = () => {
      if (getToken()) void refetchProfile(false);
    };
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onController);
  }, [refetchProfile]);

  // Garantir que loading não fique true para sempre (ex.: API inacessível)
  useEffect(() => {
    const t = setTimeout(() => {
      setState((s) => (s.loading ? { ...s, loading: false } : s));
    }, 5000);
    return () => clearTimeout(t);
  }, []);

  const beginSession = useCallback(() => {
    passwordCleared.current = false;
    profileRequest.current += 1;
  }, []);

  /**
   * Restaura a unidade salva (multi-unidade) a partir de um perfil já carregado, sem repetir o GET /me
   * que acabou de trazer esse mesmo perfil. Mesma regra de refetchProfile(true).
   */
  const restoreSelectedBarbershop = useCallback(async (profile: Profile) => {
    if (!profile.barbershops || profile.barbershops.length <= 1) return;
    const saved = localStorage.getItem(SELECTED_BARBERSHOP_KEY);
    if (!saved || !profile.barbershops.some((b) => b.id === saved) || saved === profile.barbershop_id) return;
    const requestId = profileRequest.current;
    try {
      const { token } = await authApi.switchBarbershop(saved);
      setToken(token);
      const switched = normalizeAuthProfile(await authApi.me());
      if (requestId !== profileRequest.current) return;
      applyProfile(switched);
    } catch {
      localStorage.removeItem(SELECTED_BARBERSHOP_KEY);
    }
  }, [applyProfile]);

  const login = useCallback(async (email: string, password: string) => {
    beginSession();
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const { token, me } = await authApi.login(email, password);
      setToken(token);
      if (me && typeof me === "object" && typeof me.id === "string") {
        // Backend novo: o login já devolve o perfil completo (igual ao /me). Evita 2 GETs sequenciais antes de navegar.
        const profile = applyProfile(normalizeAuthProfile(me));
        setState((s) => ({ ...s, error: null }));
        restoredBarbershopRef.current = true;
        await restoreSelectedBarbershop(profile);
        return;
      }
      applyProfile(normalizeAuthProfile(await authApi.me()));
      setState((s) => ({ ...s, error: null }));
      restoredBarbershopRef.current = false;
      await refetchProfile(true);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Falha no login";
      setState((s) => ({ ...s, profile: null, loading: false, error: message }));
      throw e;
    }
  }, [applyProfile, beginSession, refetchProfile, restoreSelectedBarbershop]);

  const loginWithToken = useCallback(async (token: string, opts?: { skipRefetch?: boolean }) => {
    beginSession();
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setToken(token);
      applyProfile(normalizeAuthProfile(await authApi.me()));
      setState((s) => ({ ...s, error: null }));
      restoredBarbershopRef.current = false;
      if (!opts?.skipRefetch) await refetchProfile(true);
    } catch (e) {
      clearToken();
      localStorage.removeItem("profile");
      const message = e instanceof Error ? e.message : "Falha no login";
      setState((s) => ({ ...s, profile: null, loading: false, error: message }));
      throw e;
    }
  }, [applyProfile, beginSession, refetchProfile]);

  const clearMustChangePassword = useCallback(() => {
    passwordCleared.current = true;
    profileRequest.current += 1;
    setState((s) => {
      if (!s.profile) return s;
      const profile = { ...s.profile, must_change_password: false };
      localStorage.setItem("profile", JSON.stringify(profile));
      return { ...s, profile };
    });
  }, []);

  const logout = useCallback(() => {
    clearToken();
    localStorage.removeItem("profile");
    localStorage.removeItem(SELECTED_BARBERSHOP_KEY);
    localStorage.removeItem(SELECTED_SCOPE_KEY);
    setBarbershopScope(null);
    passwordCleared.current = false;
    profileRequest.current += 1;
    restoredBarbershopRef.current = false;
    setState((s) => ({ ...s, profile: null, selectedScope: null }));
  }, []);

  const switchBarbershop = useCallback(async (barbershopId: string) => {
    setState((s) => ({ ...s, switchError: null, selectedScope: null }));
    setBarbershopScope(null);
    localStorage.removeItem(SELECTED_SCOPE_KEY);
    setSwitchingBarbershop(true);
    try {
      const { token } = await authApi.switchBarbershop(barbershopId);
      setToken(token);
      localStorage.setItem(SELECTED_BARBERSHOP_KEY, barbershopId);
      await refetchProfile(false);
    } catch (e) {
      localStorage.removeItem(SELECTED_BARBERSHOP_KEY);
      const message = e instanceof Error ? e.message : "Falha ao trocar de unidade";
      setState((s) => ({ ...s, switchError: message }));
      throw e;
    } finally {
      setSwitchingBarbershop(false);
    }
  }, [refetchProfile]);

  const clearSwitchError = useCallback(() => {
    setState((s) => ({ ...s, switchError: null }));
  }, []);

  const setSelectedScope = useCallback((scope: "__all__" | null) => {
    if (scope) {
      localStorage.setItem(SELECTED_SCOPE_KEY, scope);
      setBarbershopScope(scope);
    } else {
      localStorage.removeItem(SELECTED_SCOPE_KEY);
      setBarbershopScope(null);
    }
    setState((s) => ({ ...s, selectedScope: scope }));
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, loginWithToken, logout, refetchProfile, clearMustChangePassword, switchBarbershop, setSelectedScope, switchingBarbershop, clearSwitchError }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

if (import.meta.hot) {
  import.meta.hot.accept(() => {
    import.meta.hot?.invalidate();
  });
}

