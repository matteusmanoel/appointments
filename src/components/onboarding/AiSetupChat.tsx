import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Check, Send, Sparkles } from "lucide-react";
import { onboardingApi, type OnboardingChatMessage, type OnboardingDraft, type OnboardingStage } from "@/lib/api";
import { useVisualViewport } from "@/hooks/use-visual-viewport";

type Msg = { id: number; role: "assistant" | "user"; text: string };

const EMPTY: OnboardingDraft = { barbers: [], services: [] };
/** Quantas mensagens recentes vão junto para o backend dar contexto ao modelo. */
const HISTORY_LIMIT = 12;
const HISTORY_CONTENT_MAX = 1000;

function buildHistory(messages: Msg[]): OnboardingChatMessage[] {
  return messages.slice(-HISTORY_LIMIT).map((m) => ({ role: m.role, content: m.text.slice(0, HISTORY_CONTENT_MAX) }));
}

const OFFLINE = "Não consegui falar com o servidor agora. Tente de novo em instantes.";

function Chip({ done, label }: { done: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs transition-all duration-500 motion-reduce:transition-none ${
        done ? "bg-primary/15 text-primary scale-100" : "bg-muted text-muted-foreground scale-95"
      }`}
    >
      {done && <Check className="h-3 w-3" aria-hidden />}
      {label}
    </span>
  );
}

export function AiSetupChat(props: { onDone: () => void; onClose: () => void }) {
  const { onDone, onClose } = props;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState<OnboardingDraft>(EMPTY);
  const [stage, setStage] = useState<OnboardingStage>("whatsapp");
  const [quick, setQuick] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const idRef = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const messagesRef = useRef<Msg[]>([]);
  messagesRef.current = messages;
  const vv = useVisualViewport();

  const push = useCallback((role: Msg["role"], text: string) => {
    setMessages((m) => [...m, { id: ++idRef.current, role, text }]);
  }, []);

  const save = useCallback(
    async (d: OnboardingDraft) => {
      setSaving(true);
      try {
        await onboardingApi.applyAiDraft(d);
        onDone();
      } catch {
        push("assistant", "Não consegui salvar agora. Toque em \"Salvar e continuar\" para tentar de novo.");
        setSaving(false);
      }
    },
    [onDone, push],
  );

  const send = useCallback(
    async (text: string, current: { draft: OnboardingDraft; stage: OnboardingStage }, history: OnboardingChatMessage[] = []) => {
      setBusy(true);
      setQuick([]);
      try {
        const r = await onboardingApi.aiChat({ message: text, draft: current.draft, stage: current.stage, history });
        setDraft(r.draft);
        setStage(r.stage);
        push("assistant", r.reply);
        setQuick(r.quickReplies ?? []);
        if (r.stage === "done") await save(r.draft);
      } catch {
        push("assistant", OFFLINE);
      } finally {
        setBusy(false);
      }
    },
    [push, save],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void send("", { draft: EMPTY, stage: "whatsapp" });
  }, [send]);

  // Rola até a última mensagem: nova mensagem, resposta chegando, chips e quando o teclado abre/fecha.
  const scrollToEnd = useCallback(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      return;
    }
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, []);

  useEffect(() => {
    scrollToEnd();
    // O teclado do iOS anima por ~250ms; garante o fim depois do resize.
    const t = window.setTimeout(scrollToEnd, 300);
    return () => window.clearTimeout(t);
  }, [messages, busy, quick, stage, saving, vv.height, vv.offsetTop, scrollToEnd]);

  const submit = (text: string) => {
    const t = text.trim();
    if (!t || busy || saving) return;
    setInput("");
    push("user", t);
    // Histórico = conversa antes desta mensagem (a mensagem atual vai em `message`).
    void send(t, { draft, stage }, buildHistory(messagesRef.current));
  };

  // Ocupa exatamente a área visível acima do teclado (iOS Safari desloca o viewport visual ao focar).
  // Sem suporte a visualViewport, fica h-[100dvh].
  const viewportStyle: CSSProperties | undefined =
    vv.height != null
      ? {
          height: `${vv.height}px`,
          maxHeight: `${vv.height}px`,
          transform: vv.offsetTop ? `translateY(${vv.offsetTop}px)` : undefined,
        }
      : undefined;

  const filled = {
    whatsapp: !!draft.whatsapp,
    barbers: draft.barbers.length,
    services: draft.services.length,
    hours: !!draft.hours,
  };

  return (
    <div
      className="fixed inset-x-0 top-0 z-50 flex h-[100dvh] min-h-0 flex-col overflow-hidden overscroll-none bg-background"
      style={viewportStyle}
      data-keyboard-open={vv.keyboardOpen ? "true" : undefined}
      data-testid="ai-setup-chat"
    >
      <header className="flex shrink-0 items-center gap-2 border-b px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button
          type="button"
          aria-label="Voltar ao formulário"
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <Sparkles className="h-5 w-5 text-primary" aria-hidden />
        <h2 className="text-base font-semibold">Assistente NavalhIA</h2>
      </header>

      <section aria-label="Resumo" className="flex shrink-0 flex-wrap gap-2 border-b bg-muted/30 px-4 py-2">
        <Chip done={filled.whatsapp} label="WhatsApp" />
        <Chip done={filled.barbers > 0} label={`Barbeiros ${filled.barbers}`} />
        <Chip done={filled.services > 0} label={`Serviços ${filled.services}`} />
        <Chip done={filled.hours} label="Horário" />
      </section>

      <div
        ref={listRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 [-webkit-overflow-scrolling:touch]"
        aria-live="polite"
        data-testid="ai-setup-messages"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex animate-in fade-in slide-in-from-bottom-2 duration-300 motion-reduce:animate-none ${
              m.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            <div
              className={`max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm ${
                m.role === "user" ? "bg-primary text-primary-foreground rounded-br-sm" : "bg-muted rounded-bl-sm"
              }`}
            >
              {m.text}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start" role="status" aria-label="Digitando">
            <div className="flex gap-1 rounded-2xl rounded-bl-sm bg-muted px-4 py-3">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="h-2 w-2 animate-pulse rounded-full bg-muted-foreground/60 motion-reduce:animate-none"
                  style={{ animationDelay: `${i * 150}ms` }}
                />
              ))}
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <footer
        className={`shrink-0 border-t bg-background px-4 pt-2 ${
          vv.keyboardOpen ? "pb-2" : "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        }`}
      >
        {stage === "review" && !busy && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(draft)}
            className="mb-2 h-11 w-full rounded-full bg-primary text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            Salvar e continuar
          </button>
        )}
        {quick.length > 0 && !busy && (
          <div className="mb-2 flex flex-wrap gap-2">
            {quick.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submit(q)}
                className="rounded-full border px-3 py-1.5 text-sm hover:bg-muted"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={1000}
            placeholder="Digite sua resposta"
            aria-label="Sua resposta"
            className="h-11 flex-1 rounded-full border bg-background px-4 text-base outline-none focus:ring-2 focus:ring-primary/40"
          />
          <button
            type="submit"
            aria-label="Enviar"
            disabled={busy || saving || !input.trim()}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </footer>
    </div>
  );
}
