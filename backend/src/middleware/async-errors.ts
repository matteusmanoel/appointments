import type { NextFunction, Request, Response } from "express";
import expressLayer from "express/lib/router/layer.js";
import { isAllowedCorsOrigin } from "../lib/cors-origins.js";

/**
 * Express 4 não captura rejeições de handlers `async`. Quando um handler rejeita
 * (ex.: falha/timeout do pool do Neon em GET /api/barbers), a resposta nunca é enviada,
 * a requisição fica pendurada até o API Gateway estourar a integração (29 s) e o gateway
 * devolve um 5xx gerado por ele mesmo, sem `Access-Control-Allow-Origin`. No navegador isso
 * aparece como "blocked by CORS policy", mascarando o erro real.
 *
 * Este patch encaminha a rejeição para `next(err)`, que chega ao error handler global.
 */
type AnyHandler = (...args: unknown[]) => unknown;
interface LayerLike {
  handle: AnyHandler;
  handle_request: (req: Request, res: Response, next: NextFunction) => void;
  handle_error: (err: unknown, req: Request, res: Response, next: NextFunction) => void;
}

let patched = false;

function forwardIfPromise(ret: unknown, onReject: (err: unknown) => void): void {
  if (ret && typeof (ret as PromiseLike<unknown>).then === "function") {
    (ret as PromiseLike<unknown>).then(undefined, (err: unknown) => onReject(err));
  }
}

export function patchExpressAsyncErrors(): void {
  if (patched) return;
  patched = true;
  // Import estático (não createRequire): o bundle ESM das Lambdas (esbuild) não leva node_modules.
  const Layer = expressLayer as unknown as { prototype: LayerLike };

  Layer.prototype.handle_request = function (req, res, next) {
    const fn = this.handle;
    if (fn.length > 3) {
      // Error handler: não é um handler de requisição comum.
      next();
      return;
    }
    try {
      forwardIfPromise(fn(req, res, next), (err) => next(err ?? new Error("Async handler rejected")));
    } catch (err) {
      next(err);
    }
  };

  Layer.prototype.handle_error = function (err, req, res, next) {
    const fn = this.handle;
    if (fn.length !== 4) {
      next(err);
      return;
    }
    try {
      forwardIfPromise(fn(err, req, res, next), (e) => next(e ?? err));
    } catch (e) {
      next(e);
    }
  };
}

/** Garante os headers CORS em respostas de erro geradas fora do middleware `cors`. */
export function ensureCorsHeaders(req: Request, res: Response): void {
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !isAllowedCorsOrigin(origin) || res.headersSent) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Credentials", "true");
  const vary = res.getHeader("Vary");
  if (!vary) res.setHeader("Vary", "Origin");
  else if (typeof vary === "string" && !/\borigin\b/i.test(vary)) res.setHeader("Vary", `${vary}, Origin`);
}

/** Error handler global: responde JSON com CORS em vez de deixar a requisição pendurada. */
export function globalErrorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  const rawStatus = (err as { status?: unknown; statusCode?: unknown } | null) ?? {};
  const status =
    typeof rawStatus.status === "number"
      ? rawStatus.status
      : typeof rawStatus.statusCode === "number"
        ? rawStatus.statusCode
        : 500;
  console.error("unhandled route error:", req.method, req.originalUrl, err instanceof Error ? err.message : err);
  if (res.headersSent) {
    next(err);
    return;
  }
  ensureCorsHeaders(req, res);
  // Erros de parse do body (JSON inválido, payload grande) mantêm o 4xx original.
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: "Bad request" });
    return;
  }
  res.status(500).json({ error: "Internal server error" });
}
