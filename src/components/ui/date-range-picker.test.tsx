import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DateRangePicker } from "./date-range-picker";

const mobile = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mobile.value }));

const range = { from: new Date(2026, 10, 18), to: new Date(2026, 11, 18) };

function open() {
  fireEvent.click(screen.getByRole("button", { name: /nov|Período|Quarta|Quinta|Sexta|Sábado|Domingo|Segunda|Terça|\d/ }));
}

describe("DateRangePicker", () => {
  beforeEach(() => {
    mobile.value = false;
  });

  it("no celular mostra formato curto e 1 mês", () => {
    mobile.value = true;
    render(<DateRangePicker value={range} onChange={() => {}} />);
    expect(screen.getByText("18 nov – 18 dez")).toBeTruthy();
    open();
    expect(document.querySelectorAll("table[role='grid']").length).toBe(1);
  });

  it("no desktop mostra 2 meses e texto longo", () => {
    render(<DateRangePicker value={range} onChange={() => {}} />);
    expect(screen.queryByText("18 nov – 18 dez")).toBeNull();
    open();
    expect(document.querySelectorAll("table[role='grid']").length).toBe(2);
  });
});
