import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("service worker", () => {
  const source = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");

  it("não coloca /api no cache e descarta o cache antigo que guardava o /me", () => {
    expect(source).toContain('pathname.startsWith("/api/")');
    const apiGuard = source.indexOf('pathname.startsWith("/api/")');
    const cacheMatch = source.indexOf("caches.match(request)");
    expect(apiGuard).toBeGreaterThan(0);
    expect(apiGuard).toBeLessThan(cacheMatch);
    expect(source).toContain('const CACHE_NAME = "navalhia-v3"');
    expect(source).toContain('"/logo-v5.png"');
    expect(source).not.toContain("logo-app.svg");
    expect(source).not.toContain("navalhia-v1");
    expect(source).not.toContain("navalhia-v2");
  });
});
