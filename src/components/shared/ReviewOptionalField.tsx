import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

export interface ReviewOptionalFieldProps {
  label: string;
  value?: string | null;
  placeholder?: string;
  onChange: (value: string) => void;
  emptyText?: string;
  maxLength?: number;
  rows?: number;
}

/**
 * Campo opcional exibido só na etapa de revisão: "Label: valor|nenhuma" com
 * botão Adicionar/Editar que abre um Textarea inline.
 */
export function ReviewOptionalField({
  label,
  value,
  placeholder,
  onChange,
  emptyText = "nenhuma",
  maxLength,
  rows = 3,
}: ReviewOptionalFieldProps) {
  const [editing, setEditing] = useState(false);
  const text = value?.trim() ?? "";
  const id = `review-optional-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <section className="rounded-xl border bg-muted/30 p-4 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words">
          <span className="text-muted-foreground">{label}: </span>
          <span className="font-medium">{text || emptyText}</span>
        </p>
        {!editing && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto shrink-0 p-0"
            onClick={() => setEditing(true)}
          >
            {text ? "Editar" : "Adicionar"}
          </Button>
        )}
      </div>
      {editing && (
        <div className="mt-3 space-y-2">
          <label htmlFor={id} className="sr-only">
            {label}
          </label>
          <Textarea
            id={id}
            rows={rows}
            autoFocus
            maxLength={maxLength}
            placeholder={placeholder}
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
          />
          <Button type="button" size="sm" variant="secondary" onClick={() => setEditing(false)}>
            Pronto
          </Button>
        </div>
      )}
    </section>
  );
}
