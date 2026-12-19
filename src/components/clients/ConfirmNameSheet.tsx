import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clientsApi, type Client } from "@/lib/api";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { getValidWhatsappName } from "./whatsapp-name";

interface ConfirmNameSheetProps {
  client: Client;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirmed?: () => void;
}

/** Bottom-sheet (mobile) / modal (desktop) para confirmar o nome do cliente. */
export function ConfirmNameSheet({ client, open, onOpenChange, onConfirmed }: ConfirmNameSheetProps) {
  const queryClient = useQueryClient();
  const whatsappName = getValidWhatsappName(client.whatsapp_contact_name);
  const [name, setName] = useState(client.name);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(client.name);
      setError(null);
    }
  }, [open, client.id, client.name]);

  const confirm = useMutation({
    mutationFn: (trimmed: string) =>
      clientsApi.update(client.id, { name: trimmed, name_confirmed: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      toastSuccess("Nome confirmado.");
      onConfirmed?.();
      onOpenChange(false);
    },
    onError: () => toastError("Erro ao confirmar o nome."),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Informe o nome do cliente.");
      return;
    }
    setError(null);
    confirm.mutate(trimmed);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !confirm.isPending && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Confirmar nome</DialogTitle>
          <DialogDescription>Confira como este cliente deve aparecer no sistema.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Nome no WhatsApp</p>
            {whatsappName ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{whatsappName}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setName(whatsappName);
                    setError(null);
                  }}
                >
                  Usar nome do WhatsApp
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Nome do WhatsApp indisponível</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="confirm-client-name">Nome no sistema</Label>
            <Input
              id="confirm-client-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              aria-invalid={!!error}
              aria-describedby={error ? "confirm-client-name-error" : undefined}
              autoComplete="off"
            />
            {error && (
              <p id="confirm-client-name-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={confirm.isPending}>
            Confirmar nome
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
