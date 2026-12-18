import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("service worker", () => {
  const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");

  it("não coloca /api no cache e descarta o cache antigo que guardava o /me", () => {
    expect(source).toContain('pathname.startsWith("/api/")');
    const handler = source.slice(source.indexOf('addEventListener("fetch"'));
    const apiGuard = handler.indexOf('pathname.startsWith("/api/")');
    const cacheMatch = handler.search(/networkFirstHtml\(request\)|cacheFirstAsset\(request/);
    expect(cacheMatch).toBeGreaterThan(0);
    expect(apiGuard).toBeGreaterThan(0);
    expect(apiGuard).toBeLessThan(cacheMatch);
    expect(source).toContain('"/logo-v5.png"');
    expect(source).not.toContain("logo-app.svg");
    expect(source).not.toContain("navalhia-v1");
    expect(source).not.toContain("navalhia-v2");
  });

  it("usa o cache navalhia-v4, apaga caches antigos e assume o controle", () => {
    expect(source).toContain('const CACHE_NAME = "navalhia-v4"');
    expect(source).not.toContain("navalhia-v3");
    expect(source).toContain("self.skipWaiting()");
    expect(source).toContain("self.clients.claim()");
    expect(source).toContain("key !== CACHE_NAME");
  });

  it("busca HTML/navegações na rede primeiro e só usa cache offline", () => {
    expect(source).toContain('request.mode === "navigate"');
    expect(source).toContain('url.pathname === "/index.html"');
    expect(source).toContain("networkFirstHtml(request)");
    const fn = source.slice(
      source.indexOf("async function networkFirstHtml"),
      source.indexOf("async function cacheFirstAsset")
    );
    const network = fn.indexOf("await fetch(request)");
    const fallback = fn.indexOf("await caches.match(request)");
    expect(network).toBeGreaterThan(0);
    expect(fallback).toBeGreaterThan(network);
    expect(fn).toContain("catch");
  });

  it("nunca guarda text/html no lugar de /assets/*, /sw.js ou /manifest.json", () => {
    expect(source).toContain("function isHtml(");
    expect(source).toContain('includes("text/html")');
    expect(source).toContain('url.pathname.startsWith("/assets/")');
    expect(source).toContain('url.pathname === "/sw.js"');
    expect(source).toContain('url.pathname === "/manifest.json"');
    expect(source).toContain("!(neverCacheHtml && isHtml(networkResponse))");
    expect(source).toContain("!(isAsset && isHtml(cached))");
  });

  it("não devolve o HTML da página quando um JS/CSS/asset falha", () => {
    const fn = source.slice(source.indexOf("async function cacheFirstAsset"));
    expect(fn).not.toContain('caches.match("/")');
    expect(fn).toContain("Response.error()");
  });
});

describe("vercel.json", () => {
  const config = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));

  it("não reescreve /assets/* inexistente para index.html", () => {
    const sources: string[] = config.rewrites.map((r: { source: string }) => r.source);
    expect(sources).toContain("/((?!assets/).*)");
    expect(sources).not.toContain("/(.*)");
    const re = new RegExp("^/((?!assets/).*)/?$");
    expect(re.test("/assets/index-antigo.js")).toBe(false);
    expect(re.test("/login")).toBe(true);
    expect(re.test("/")).toBe(true);
  });

  it("faz o navegador sempre revalidar o sw.js", () => {
    const rule = config.headers.find((h: { source: string }) => h.source === "/sw.js");
    expect(rule).toBeTruthy();
    const cc = rule.headers.find((h: { key: string }) => h.key === "Cache-Control");
    expect(cc.value).toMatch(/no-cache|max-age=0/);
    expect(cc.value).toContain("must-revalidate");
  });
});
