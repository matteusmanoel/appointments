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
    expect(progress()).toBe("1/4");
    expect(screen.queryByRole("button", { name: "Voltar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(progress()).toBe("2/4");
    expect(screen.getByText("Qual é o nome?")).toBeInTheDocument();
    expect(screen.getByText("Como aparece na agenda.")).toBeInTheDocument();
  });

  it("valida a etapa antes de avançar sem perder os dados", async () => {
    render(<Harness skipBranch />);
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o nome.");
    expect(progress()).toBe("1/3");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "João" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("2/3"));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(progress()).toBe("1/3");
    expect(screen.getByLabelText("Nome")).toHaveValue("João");
  });

  it("pula etapa condicional automaticamente", () => {
    render(<Harness skipBranch />);
    expect(screen.queryByText("Qual filial?")).toBeNull();
    expect(screen.getByText("Qual é o nome?")).toBeInTheDocument();
    expect(progress()).toBe("1/3");
  });

  it("avança com Enter em input simples, mas não em textarea", async () => {
    render(<Harness skipBranch />);
    const input = screen.getByLabelText("Nome");
    fireEvent.change(input, { target: { value: "Ana" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(progress()).toBe("2/3"));
    const textarea = screen.getByLabelText("Observações");
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(progress()).toBe("2/3");
  });

  it("permite pular etapa opcional e envia na última etapa", async () => {
    const onSubmit = vi.fn();
    render(<Harness skipBranch onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Ana" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("2/3"));
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));
    expect(progress()).toBe("3/3");
    expect(screen.getByText("Resumo: Ana")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ name: "Ana", notes: "" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("tem botão de fechar circular e CTA pill full-width", () => {
    render(<Harness />);
    const close = screen.getByRole("button", { name: "Fechar" });
    expect(close.className).toContain("h-10 w-10");
    expect(close.className).toContain("rounded-full");
    const cta = screen.getByRole("button", { name: "Continuar" });
    expect(cta.className).toContain("rounded-full");
    expect(cta.className).toContain("min-h-12");
  });

  it("renderiza como bottom-sheet alto no mobile com puxador", () => {
    render(<Harness />);
    const dialog = screen.getByTestId("step-flow-dialog");
    expect(dialog.className).toContain("max-md:h-[88dvh]");
    expect(dialog.className).toContain("max-md:bottom-0");
    expect(dialog.className).toContain("max-md:rounded-t-3xl");
    expect(screen.getByTestId("sheet-handle")).toBeInTheDocument();
  });
});

type Values = { name: string; phone: string; notes: string };

function ReviewHarness({
  mode = "create",
  initial = { name: "", phone: "", notes: "" },
  onSubmit = vi.fn(),
}: {
  mode?: "create" | "edit";
  initial?: Values;
  onSubmit?: (values: Values) => void;
}) {
  const [open, setOpen] = useState(true);
  const [values, setValues] = useState<Values>(initial);
  const set = (k: keyof Values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const steps: StepFlowStep[] = [
    {
      id: "name",
      question: "Qual o nome do serviço?",
      content: <input aria-label="Nome" value={values.name} onChange={set("name")} />,
      validate: () => (values.name.trim().length < 2 ? "Informe o nome." : null),
    },
    {
      id: "phone",
      question: "Qual o telefone?",
      content: <input aria-label="Telefone" value={values.phone} onChange={set("phone")} />,
    },
    {
      id: "notes",
      question: "Alguma observação?",
      optional: true,
      content: <textarea aria-label="Observações" value={values.notes} onChange={set("notes")} />,
    },
  ];
  return (
    <StepFlowDialog
      open={open}
      onOpenChange={setOpen}
      mode={mode}
      title={mode === "edit" ? "Editar serviço" : "Novo serviço"}
      steps={steps}
      submitLabel="Salvar"
      onSubmit={() => onSubmit(values)}
      reviewItems={[
        { label: "Nome", value: values.name, stepId: "name" },
        { label: "Telefone", value: values.phone, stepId: "phone" },
        { label: "Observações", value: values.notes, stepId: "notes" },
        { label: "Criado por", value: "Equipe" },
      ]}
    />
  );
}

describe("StepFlowDialog com revisão Confere?", () => {
  it("modo criação: percorre as etapas, chega no Confere? e ajusta um campo pelo lápis", async () => {
    const onSubmit = vi.fn();
    render(<ReviewHarness onSubmit={onSubmit} />);
    expect(screen.getByRole("heading", { name: "Novo serviço" })).toBeInTheDocument();
    expect(progress()).toBe("1/3");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Corte" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("2/3"));
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: "45999990000" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("3/3"));
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));

    // Confere?
    await waitFor(() => expect(progress()).toBe("Revisão"));
    expect(screen.getByRole("heading", { name: "Confere?" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    // Linha só leitura não vira botão.
    expect(screen.queryByRole("button", { name: /Editar Criado por/ })).toBeNull();
    expect(screen.getByText("Equipe")).toBeInTheDocument();

    // Lápis abre a etapa em modo "Ajuste".
    fireEvent.click(screen.getByRole("button", { name: "Editar Nome: Corte" }));
    await waitFor(() => expect(progress()).toBe("Ajuste"));
    expect(screen.getByText("Qual o nome do serviço?")).toBeInTheDocument();

    // Voltar no Ajuste retorna ao Confere? sem perder nada.
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(progress()).toBe("Revisão"));

    // Ajusta de verdade: valida e volta direto ao Confere?.
    fireEvent.click(screen.getByRole("button", { name: "Editar Nome: Corte" }));
    await waitFor(() => expect(progress()).toBe("Ajuste"));
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o nome.");
    expect(progress()).toBe("Ajuste");
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Corte degradê" } });
    fireEvent.keyDown(screen.getByLabelText("Nome"), { key: "Enter" });
    await waitFor(() => expect(progress()).toBe("Revisão"));
    expect(screen.getByRole("button", { name: "Editar Nome: Corte degradê" })).toBeInTheDocument();

    // No Confere? da criação, Voltar leva à última etapa.
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(progress()).toBe("3/3"));
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
    await waitFor(() => expect(progress()).toBe("Revisão"));

    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ name: "Corte degradê", phone: "45999990000", notes: "" }),
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("modo edição: abre direto no Confere?, ajusta um campo e salva", async () => {
    const onSubmit = vi.fn();
    render(
      <ReviewHarness
        mode="edit"
        initial={{ name: "Barba", phone: "45988887777", notes: "Cliente fiel" }}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByRole("heading", { name: "Editar serviço" })).toBeInTheDocument();
    expect(progress()).toBe("Revisão");
    expect(screen.getByRole("heading", { name: "Confere?" })).toBeInTheDocument();
    // Abriu direto na revisão: sem Voltar.
    expect(screen.queryByRole("button", { name: "Voltar" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Editar Telefone: 45988887777" }));
    await waitFor(() => expect(progress()).toBe("Ajuste"));
    expect(screen.getByText("Qual o telefone?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: "45911112222" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar" }));

    await waitFor(() => expect(progress()).toBe("Revisão"));
    expect(screen.getByRole("button", { name: "Editar Telefone: 45911112222" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({ name: "Barba", phone: "45911112222", notes: "Cliente fiel" }),
    );
  });

  it("modo edição: bloqueia o salvar quando uma etapa obrigatória está inválida e abre o Ajuste", async () => {
    const onSubmit = vi.fn();
    render(<ReviewHarness mode="edit" initial={{ name: "", phone: "", notes: "" }} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Informe o nome.");
    expect(progress()).toBe("Ajuste");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
