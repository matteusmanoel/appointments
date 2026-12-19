import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface ReviewNotesFieldProps {
  /** Rótulo no singular, ex.: "Observação". */
  label?: string;
  value: string | undefined | null;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * Campo opcional de observação exibido só na tela de revisão ("Confere?"):
 * mostra o texto atual (ou "nenhuma") e um gatilho inline que revela o Textarea.
 */
export function ReviewNotesField({
  label = "Observação",
  value,
  onChange,
  placeholder = "Escreva aqui",
  disabled,
}: ReviewNotesFieldProps) {
  const [editing, setEditing] = useState(false);
  const text = (value ?? "").trim();

  return (
    <div className="space-y-2" data-testid="review-notes-field">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="text-muted-foreground">{label}: </span>
          <span className="break-words font-medium text-foreground">{text || "nenhuma"}</span>
        </p>
        {!editing && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="h-8 shrink-0 px-2 text-primary"
            onClick={() => setEditing(true)}
            aria-label={text ? `Editar ${label.toLowerCase()}` : `Adicionar ${label.toLowerCase()}`}
          >
            {text ? "Editar" : "Adicionar"}
          </Button>
        )}
      </div>
      {editing && (
        <div className="space-y-2">
          <Textarea
            autoFocus
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-label={label}
            disabled={disabled}
            className="resize-none"
          />
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>
            Pronto
          </Button>
        </div>
      )}
    </div>
  );
}
