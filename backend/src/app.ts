import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { corsOrigins } from "./lib/cors-origins.js";
import { globalErrorHandler, patchExpressAsyncErrors } from "./middleware/async-errors.js";

import { apiRouter } from "./routes/index.js";
import { stripeWebhookHandler } from "./routes/billing.js";

// Antes de registrar qualquer rota: rejeições de handlers async viram next(err).
patchExpressAsyncErrors();

export const app = express();
// Necessário quando rodando atrás de proxy (ngrok / API Gateway),
// pois essas camadas injetam `X-Forwarded-For` e o express-rate-limit valida isso.
app.set("trust proxy", 1);
app.use(
  cors({
    origin: corsOrigins.length > 0 ? corsOrigins : true,
    credentials: true,
  })
);
app.post("/api/billing/webhook", express.raw({ type: "application/json" }), stripeWebhookHandler);
// Guarda o corpo cru só do webhook da Meta (validação de X-Hub-Signature-256).
const defaultJson = express.json({
  verify: (req, _res, buf) => {
    if ((req as { originalUrl?: string }).originalUrl?.startsWith("/api/webhooks/whatsapp")) {
      (req as unknown as { rawBody?: string }).rawBody = buf.toString("utf8");
    }
  },
});
const uazapiText = express.text({ limit: "2mb", type: "*/*" });
// Upload manual de foto (cliente/barbeiro) em base64: até 5 MB de imagem (~6,7 MB em base64).
const photoUploadJson = express.json({ limit: "8mb" });
const PHOTO_UPLOAD_PATH = /^\/api\/(clients|barbers)\/[0-9a-f-]{36}\/photo\/?$/i;

// Uazapi webhook can send large payloads and sometimes with non-JSON content-type.
// Parse it as text, then best-effort decode to JSON so `req.body` matches our handlers.
app.use((req, res, next) => {
  if (
    (req.path === "/api/webhooks/uazapi" || req.path === "/api/webhooks/evolution") &&
    req.method === "POST"
  ) {
    return uazapiText(req, res, () => {
      const raw = typeof (req as { body?: unknown }).body === "string" ? String((req as { body?: unknown }).body) : "";
      (req as unknown as { rawBody?: string }).rawBody = raw;

      const trimmed = raw.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          (req as { body?: unknown }).body = JSON.parse(trimmed) as unknown;
        } catch {
          (req as { body?: unknown }).body = {};
        }
        return next();
      }

      // Some providers send x-www-form-urlencoded; decode to an object for diagnostics.
      if (trimmed.includes("=")) {
        const params = Object.fromEntries(new URLSearchParams(trimmed));
        const maybeJson = params.payload ?? params.data ?? params.body;
        if (typeof maybeJson === "string") {
          try {
            (req as { body?: unknown }).body = JSON.parse(maybeJson) as unknown;
          } catch {
            (req as { body?: unknown }).body = params;
          }
        } else {
          (req as { body?: unknown }).body = params;
        }
        return next();
      }

      (req as { body?: unknown }).body = {};
      return next();
    });
  }
  if (req.method === "POST" && PHOTO_UPLOAD_PATH.test(req.path)) {
    return photoUploadJson(req, res, next);
  }
  return defaultJson(req, res, next);
});

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: { error: "Too many requests" },
  standardHeaders: true,
  skip: (req) =>
    req.path === "/api/billing/webhook" ||
    req.path === "/health" ||
    req.path === "/api/webhooks/evolution" ||
    req.path === "/api/webhooks/uazapi",
});
app.use(limiter);

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api", apiRouter);

// Sempre por último: responde erros não tratados (inclusive de handlers async) com JSON + CORS.
app.use(globalErrorHandler);
