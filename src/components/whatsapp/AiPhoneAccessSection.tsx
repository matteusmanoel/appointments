import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatPhoneAsTyped } from "@/lib/input-masks";
import type { PhoneAccessMode } from "@/lib/api";
import { addPhone, formatPhoneChip, sanitizePhoneList } from "./phone-access";

export type PhoneAccessValue = {
  phone_access_mode: PhoneAccessMode;
  allowed_phones: string[];
  blocked_phones: string[];
};

interface Props {
  mode?: PhoneAccessMode;
  allowedPhones?: string[];
  blockedPhones?: string[];
  saving?: boolean;
  /** Chamado a cada alteração com o estado completo das três propriedades. */
  onChange: (value: PhoneAccessValue) => void;
}

const OPTIONS: { value: PhoneAccessMode; title: string; description: string }[] = [
  { value: "all", title: "Todos os números", description: "A IA responde a qualquer contato." },
  {
    value: "allowlist",
    title: "Somente números permitidos (Allowlist)",
    description: "Útil para testes ou atendimento restrito.",
  },
  {
    value: "blocklist",
    title: "Bloquear números específicos (Blocklist)",
    description: "A IA responde a todos, exceto os bloqueados.",
  },
];

export function AiPhoneAccessSection({ mode = "all", allowedPhones, blockedPhones, saving, onChange }: Props) {
  const [currentMode, setCurrentMode] = useState<PhoneAccessMode>(mode);
  const [allowed, setAllowed] = useState<string[]>(() => sanitizePhoneList(allowedPhones));
  const [blocked, setBlocked] = useState<string[]>(() => sanitizePhoneList(blockedPhones));
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setCurrentMode(mode), [mode]);
  useEffect(() => setAllowed(sanitizePhoneList(allowedPhones)), [allowedPhones]);
  useEffect(() => setBlocked(sanitizePhoneList(blockedPhones)), [blockedPhones]);

  const emit = (next: Partial<PhoneAccessValue>) =>
    onChange({
      phone_access_mode: currentMode,
      allowed_phones: allowed,
      blocked_phones: blocked,
      ...next,
    });

  const listMode = currentMode === "allowlist" || currentMode === "blocklist";
  const list = currentMode === "allowlist" ? allowed : blocked;

  const selectMode = (m: PhoneAccessMode) => {
    if (m === currentMode) return;
    setCurrentMode(m);
    setError(null);
    setInput("");
    emit({ phone_access_mode: m });
  };

  const add = () => {
    if (!input.trim()) return;
    const res = addPhone(list, input);
    if (res.error === "invalid") {
      setError("Número inválido. Informe DDD + número, ex.: (45) 99999-9999.");
      return;
    }
    if (res.error === "duplicate") {
      setError("Esse número já está na lista.");
      return;
    }
    setError(null);
    setInput("");
    if (currentMode === "allowlist") {
      setAllowed(res.list);
      emit({ allowed_phones: res.list });
    } else {
      setBlocked(res.list);
      emit({ blocked_phones: res.list });
    }
  };

  const remove = (phone: string) => {
    const next = list.filter((p) => p !== phone);
    if (currentMode === "allowlist") {
      setAllowed(next);
      emit({ allowed_phones: next });
    } else {
      setBlocked(next);
      emit({ blocked_phones: next });
    }
  };

  return (
    <section className="space-y-3" aria-labelledby="ai-phone-access-title">
      <div>
        <h4 id="ai-phone-access-title" className="text-sm font-semibold">
          Quem a IA pode atender
        </h4>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Use a allowlist para limitar a IA a números específicos (ótimo para testes) ou a blocklist para impedir que ela
          responda a determinados contatos.
        </p>
      </div>

      <div role="radiogroup" aria-label="Quem a IA pode atender" className="grid gap-2">
        {OPTIONS.map((o) => {
          const selected = currentMode === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={saving}
              onClick={() => selectMode(o.value)}
              className={`flex min-h-[56px] w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                selected ? "border-primary bg-primary/10" : "border-border/60 hover:bg-muted/50"
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  selected ? "border-primary" : "border-muted-foreground/50"
                }`}
              >
                {selected && <span className="h-2 w-2 rounded-full bg-primary" />}
              </span>
              <span>
                <span className="block text-sm font-medium">{o.title}</span>
                <span className="block text-xs text-muted-foreground">{o.description}</span>
              </span>
            </button>
          );
        })}
      </div>

      {listMode && (
        <div className="space-y-2">
          <Label htmlFor="ai-phone-input" className="text-xs font-medium text-muted-foreground">
            {currentMode === "allowlist" ? "Números permitidos" : "Números bloqueados"}
          </Label>
          <div className="flex gap-2">
            <Input
              id="ai-phone-input"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="(45) 99999-9999"
              value={input}
              onChange={(e) => {
                setInput(formatPhoneAsTyped(e.target.value));
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  add();
                }
              }}
              className="h-11"
            />
            <Button type="button" onClick={add} disabled={saving} className="h-11">
              Adicionar
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          {list.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {list.map((p) => (
                <li
                  key={p}
                  className="inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/50 py-1 pl-3 pr-1 text-sm"
                >
                  <span>{formatPhoneChip(p)}</span>
                  <button
                    type="button"
                    aria-label={`Remover ${formatPhoneChip(p)}`}
                    onClick={() => remove(p)}
                    disabled={saving}
                    className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-background"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {currentMode === "allowlist" && allowed.length === 0 && (
            <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">
              Com a lista vazia, a IA não responderá a nenhum número até você adicionar pelo menos um.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
