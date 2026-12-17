import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("migration do trace do simulador", () => {
  const sql = readFileSync(
    join(__dirname, "../../../supabase/migrations/20261115120000_ai_simulator_turn_traces_harden.sql"),
    "utf8",
  );

  it("só comenta a tabela depois de confirmar que ela existe", () => {
    const commentAt = sql.indexOf("COMMENT ON TABLE public.ai_simulator_turn_traces");
    const guardAt = sql.indexOf("to_regclass('public.ai_simulator_turn_traces') IS NULL");
    const blockStart = sql.indexOf("DO $$");
    const blockEnd = sql.lastIndexOf("END");
    expect(guardAt).toBeGreaterThan(blockStart);
    expect(commentAt).toBeGreaterThan(guardAt);
    expect(commentAt).toBeLessThan(blockEnd);
    expect(sql.slice(blockEnd).includes("COMMENT ON TABLE")).toBe(false);
  });

  it("continua idempotente quando a tabela já existe", () => {
    expect(sql).toContain("DROP CONSTRAINT IF EXISTS ai_simulator_turn_traces_barbershop_id_fkey");
    expect(sql).toContain("DROP CONSTRAINT IF EXISTS ai_simulator_turn_traces_conversation_id_fkey");
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS ai_simulator_turn_traces_created_at_idx");
  });
});