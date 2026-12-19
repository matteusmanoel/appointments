import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Avatar de cliente/barbeiro com foto real (WhatsApp ou upload) e fallback de iniciais.
 * Nunca mostra ícone de imagem quebrada: se a URL falhar, volta para as iniciais.
 */

const AVATAR_PALETTE = [
  "bg-violet-500",
  "bg-blue-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-amber-500",
  "bg-cyan-500",
] as const;

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function getInitials(name?: string | null): string {
  const label = name?.trim();
  if (!label) return "?";
  const parts = label.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase() || "?";
}

export function avatarColorClass(name?: string | null): string {
  const label = name?.trim() || "?";
  return AVATAR_PALETTE[hashStr(label) % AVATAR_PALETTE.length];
}

export type EntityAvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<EntityAvatarSize, string> = {
  xs: "h-7 w-7 text-[10px]",
  sm: "h-9 w-9 text-xs",
  md: "h-10 w-10 text-xs",
  lg: "h-14 w-14 text-sm",
  xl: "h-20 w-20 text-lg",
};

export interface EntityAvatarProps {
  name?: string | null;
  photoUrl?: string | null;
  size?: EntityAvatarSize;
  className?: string;
  /** Texto alternativo. Por padrão é decorativo (""), pois o nome já aparece ao lado. */
  alt?: string;
}

export function EntityAvatar({ name, photoUrl, size = "md", className, alt }: EntityAvatarProps) {
  const url = photoUrl?.trim() || null;
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(url ? "loading" : "error");

  useEffect(() => {
    setStatus(url ? "loading" : "error");
  }, [url]);

  const showImage = !!url && status !== "error";

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold text-white",
        avatarColorClass(name),
        SIZE_CLASSES[size],
        className,
      )}
      data-testid="entity-avatar"
    >
      <span aria-hidden>{getInitials(name)}</span>
      {showImage && (
        <img
          src={url}
          alt={alt ?? ""}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("error")}
          className={cn(
            "absolute inset-0 h-full w-full object-cover transition-opacity duration-300",
            status === "loaded" ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </span>
  );
}
