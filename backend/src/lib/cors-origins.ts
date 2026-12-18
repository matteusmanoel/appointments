import { config } from "../config.js";

/** Origens permitidas (CORS_ORIGIN, separadas por vírgula). Lista vazia = libera qualquer origem (dev). */
export const corsOrigins = config.corsOrigin
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export function isAllowedCorsOrigin(origin: string): boolean {
  if (corsOrigins.length === 0) return true;
  return corsOrigins.includes(origin);
}
