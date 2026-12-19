import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EntityAvatar, type EntityAvatarSize } from "@/components/EntityAvatar";
import {
  IMAGE_ACCEPT_ATTR,
  prepareImageForUpload,
  photoErrorMessage,
  type PreparedImage,
} from "@/lib/image-upload";
import { toastError, toastSuccess } from "@/lib/toast-helpers";
import { cn } from "@/lib/utils";

export interface PhotoEditorProps {
  name?: string | null;
  photoUrl?: string | null;
  /** Envia a foto já comprimida. Deve retornar a nova URL. */
  onUpload: (image: PreparedImage) => Promise<string | null | void>;
  /** Remove a foto atual. */
  onRemove?: () => Promise<unknown>;
  /** Sincroniza a foto do WhatsApp. Retorna a nova URL. Erros devem ser tratados pelo chamador (lance com mensagem pronta). */
  onSync?: () => Promise<string | null | void>;
  syncLabel?: string;
  size?: EntityAvatarSize;
  className?: string;
  disabled?: boolean;
  /** Chamado com a URL nova (ou null) após qualquer alteração bem-sucedida. */
  onChange?: (url: string | null) => void;
}

/**
 * Avatar circular com ações de foto: enviar/trocar (arquivo local comprimido via canvas),
 * remover e, opcionalmente, sincronizar do WhatsApp. Nunca expõe campo de URL.
 */
export function PhotoEditor({
  name,
  photoUrl,
  onUpload,
  onRemove,
  onSync,
  syncLabel = "Sincronizar do WhatsApp",
  size = "xl",
  className,
  disabled,
  onChange,
}: PhotoEditorProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<null | "upload" | "remove" | "sync">(null);
  const [localUrl, setLocalUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setLocalUrl(undefined);
  }, [photoUrl]);
  const current = localUrl !== undefined ? localUrl : photoUrl ?? null;
  const isBusy = busy !== null || !!disabled;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy("upload");
    try {
      const prepared = await prepareImageForUpload(file);
      const url = await onUpload(prepared);
      const next = typeof url === "string" ? url : `data:${prepared.contentType};base64,${prepared.base64}`;
      setLocalUrl(next);
      onChange?.(typeof url === "string" ? url : null);
      toastSuccess("Foto atualizada.");
    } catch (e) {
      toastError(photoErrorMessage(e));
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = async () => {
    if (!onRemove) return;
    setBusy("remove");
    try {
      await onRemove();
      setLocalUrl(null);
      onChange?.(null);
      toastSuccess("Foto removida.");
    } catch (e) {
      toastError(photoErrorMessage(e, "Não foi possível remover a foto."));
    } finally {
      setBusy(null);
    }
  };

  const handleSync = async () => {
    if (!onSync) return;
    setBusy("sync");
    try {
      const url = await onSync();
      if (typeof url === "string") {
        setLocalUrl(url);
        onChange?.(url);
      }
      toastSuccess("Foto do WhatsApp atualizada.");
    } catch (e) {
      toastError(e instanceof Error && e.message ? e.message : "Não foi possível sincronizar a foto.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={cn("flex items-center gap-4", className)}>
      <button
        type="button"
        className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background disabled:cursor-not-allowed"
        onClick={() => inputRef.current?.click()}
        disabled={isBusy}
        aria-label={current ? "Trocar foto" : "Adicionar foto"}
      >
        <EntityAvatar name={name} photoUrl={current} size={size} alt="" />
        <span
          className={cn(
            "absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white transition-opacity",
            busy ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
          )}
          aria-hidden
        >
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_ACCEPT_ATTR}
        className="hidden"
        data-testid="photo-input"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={() => inputRef.current?.click()}>
          {busy === "upload" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Camera className="mr-1.5 h-3.5 w-3.5" />}
          {current ? "Trocar foto" : "Enviar foto"}
        </Button>
        {onSync && (
          <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={() => void handleSync()}>
            {busy === "sync" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
            {syncLabel}
          </Button>
        )}
        {onRemove && current && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={isBusy}
            onClick={() => void handleRemove()}
          >
            {busy === "remove" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1.5 h-3.5 w-3.5" />}
            Remover
          </Button>
        )}
      </div>
    </div>
  );
}
