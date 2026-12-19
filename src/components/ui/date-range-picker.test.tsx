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

  it("clicar num atalho não chama onChange nem fecha", () => {
    const onChange = vi.fn();
    render(<DateRangePicker value={range} onChange={onChange} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeTruthy();
  });

  it("Aplicar confirma o rascunho e fecha", () => {
    const onChange = vi.fn();
    render(<DateRangePicker value={range} onChange={onChange} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const arg = onChange.mock.calls[0][0];
    expect(arg.from.toDateString()).toBe(new Date().toDateString());
    expect(arg.to.toDateString()).toBe(new Date().toDateString());
    expect(screen.queryByRole("button", { name: "Aplicar" })).toBeNull();
  });

  it("Cancelar descarta o rascunho e fecha sem onChange", () => {
    const onChange = vi.fn();
    render(<DateRangePicker value={range} onChange={onChange} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Aplicar" })).toBeNull();
  });

  it("ao reabrir, o rascunho volta ao valor atual", () => {
    const onChange = vi.fn();
    render(<DateRangePicker value={range} onChange={onChange} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Limpar período" }));
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    open();
    expect(screen.getByRole("button", { name: "Aplicar" })).not.toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("Aplicar fica desabilitado sem data inicial", () => {
    render(<DateRangePicker value={null} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Período" }));
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeDisabled();
  });

  it("no celular, Aplicar também confirma", () => {
    mobile.value = true;
    const onChange = vi.fn();
    render(<DateRangePicker value={range} onChange={onChange} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Últimos 7 dias" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
