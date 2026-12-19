import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StepFlowDialog, type StepFlowStep } from "./StepFlowDialog";

function Harness({
  onSubmit = vi.fn(),
  skipBranch = false,
}: {
  onSubmit?: (values: { name: string; notes: string }) => void;
  skipBranch?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const steps: StepFlowStep[] = [
    {
      id: "branch",
      question: "Qual filial?",
      skip: skipBranch,
      content: <p>Filial Centro</p>,
    },
    {
      id: "name",
      question: "Qual é o nome?",
      incentive: "Como aparece na agenda.",
      content: <input aria-label="Nome" value={name} onChange={(e) => setName(e.target.value)} />,
      validate: () => (name.trim().length < 2 ? "Informe o nome." : null),
    },
    {
      id: "notes",
      question: "Alguma observação?",
      optional: true,
      onSkip: () => setNotes(""),
      content: <textarea aria-label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} />,
    },
    {
      id: "review",
      question: "Tudo certo?",
      content: <p>Resumo: {name}</p>,
    },
  ];
  return (
    <StepFlowDialog
      open={open}
      onOpenChange={setOpen}
      title="Novo cliente"
      steps={steps}
      submitLabel="Cadastrar cliente"
      onSubmit={() => onSubmit({ name, notes })}
    />
  );
}

const progress = () => screen.getByTestId("step-flow-progress").textContent;

describe("StepFlowDialog", () => {
  it("avança, mostra progresso e esconde Voltar no primeiro passo", () => {
    render(<Harness />);
    expect(progress()).toBe("Passo 1 de 4");
    expect(screen.getByRole("button", { name: "Voltar" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(progress()).toBe("Passo 2 de 4");
    expect(screen.getByText("Qual é o nome?")).toBeInTheDocument();
    expect(screen.getByText("Como aparece na agenda.")).toBeInTheDocument();
  });

  it("valida a etapa antes de avançar sem perder os dados", async () => {
    render(<Harness skipBranch />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o nome.");
    expect(progress()).toBe("Passo 1 de 3");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "João" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("Passo 2 de 3"));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(progress()).toBe("Passo 1 de 3");
    expect(screen.getByLabelText("Nome")).toHaveValue("João");
  });

  it("pula etapa condicional automaticamente", () => {
    render(<Harness skipBranch />);
    expect(screen.queryByText("Qual filial?")).toBeNull();
    expect(screen.getByText("Qual é o nome?")).toBeInTheDocument();
    expect(progress()).toBe("Passo 1 de 3");
  });

  it("avança com Enter em input simples, mas não em textarea", async () => {
    render(<Harness skipBranch />);
    const input = screen.getByLabelText("Nome");
    fireEvent.change(input, { target: { value: "Ana" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(progress()).toBe("Passo 2 de 3"));
    const textarea = screen.getByLabelText("Observações");
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(progress()).toBe("Passo 2 de 3");
  });

  it("permite pular etapa opcional e envia na última etapa", async () => {
    const onSubmit = vi.fn();
    render(<Harness skipBranch onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("Passo 2 de 3"));
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));
    expect(progress()).toBe("Passo 3 de 3");
    expect(screen.getByText("Resumo: Ana")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ name: "Ana", notes: "" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("tem botões de voltar e fechar com área de toque >= 44px", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Voltar" }).className).toContain("h-11 w-11");
    expect(screen.getByRole("button", { name: "Fechar" }).className).toContain("h-11 w-11");
  });
});
