import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AiPhoneAccessSection } from "./AiPhoneAccessSection";

describe("AiPhoneAccessSection", () => {
  it("mostra aviso com allowlist vazia", () => {
    render(<AiPhoneAccessSection mode="allowlist" allowedPhones={[]} onChange={() => {}} />);
    expect(screen.getByText(/Com a lista vazia, a IA não responderá a nenhum número/)).toBeInTheDocument();
  });

  it("não mostra input no modo todos", () => {
    render(<AiPhoneAccessSection mode="all" onChange={() => {}} />);
    expect(screen.queryByPlaceholderText("(45) 99999-9999")).not.toBeInTheDocument();
  });

  it("adiciona, deduplica e remove números", () => {
    const onChange = vi.fn();
    render(<AiPhoneAccessSection mode="allowlist" allowedPhones={[]} onChange={onChange} />);
    const input = screen.getByPlaceholderText("(45) 99999-9999");
    fireEvent.change(input, { target: { value: "45999999999" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith({
      phone_access_mode: "allowlist",
      allowed_phones: ["5545999999999"],
      blocked_phones: [],
    });
    expect(screen.getByText("(45) 99999-9999")).toBeInTheDocument();
    expect(screen.queryByText(/Com a lista vazia/)).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "45999999999" } });
    fireEvent.click(screen.getByText("Adicionar"));
    expect(screen.getByText("Esse número já está na lista.")).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Remover (45) 99999-9999"));
    expect(onChange).toHaveBeenLastCalledWith({
      phone_access_mode: "allowlist",
      allowed_phones: [],
      blocked_phones: [],
    });
  });

  it("rejeita número inválido e mantém listas separadas ao trocar de modo", () => {
    const onChange = vi.fn();
    render(<AiPhoneAccessSection mode="allowlist" allowedPhones={["5545999999999"]} blockedPhones={["5511988887777"]} onChange={onChange} />);
    const input = screen.getByPlaceholderText("(45) 99999-9999");
    fireEvent.change(input, { target: { value: "123" } });
    fireEvent.click(screen.getByText("Adicionar"));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Blocklist/ }));
    expect(onChange).toHaveBeenLastCalledWith({
      phone_access_mode: "blocklist",
      allowed_phones: ["5545999999999"],
      blocked_phones: ["5511988887777"],
    });
    expect(screen.getByText("(11) 98888-7777")).toBeInTheDocument();
  });
});
