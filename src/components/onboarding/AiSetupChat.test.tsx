import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AiSetupChat } from "./AiSetupChat";

const aiChat = vi.fn();
const applyAiDraft = vi.fn();

vi.mock("@/lib/api", () => ({
  get onboardingApi() {
    return { aiChat, applyAiDraft };
  },
}));

describe("AiSetupChat", () => {
  beforeEach(() => {
    aiChat.mockReset();
    applyAiDraft.mockReset();
  });

  it("mostra a saudação, envia mensagem e renderiza a resposta", async () => {
    aiChat
      .mockResolvedValueOnce({ reply: "Qual o WhatsApp?", draft: { barbers: [], services: [] }, stage: "whatsapp", mode: "guided" })
      .mockResolvedValueOnce({
        reply: "Anotei o número.",
        draft: { whatsapp: "5545988432998", barbers: [], services: [] },
        stage: "barbers",
        mode: "guided",
      });
    render(<AiSetupChat onDone={() => {}} onClose={() => {}} />);
    expect(await screen.findByText("Qual o WhatsApp?")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Sua resposta"), { target: { value: "45 98843-2998" } });
    fireEvent.click(screen.getByLabelText("Enviar"));

    expect(await screen.findByText("Anotei o número.")).toBeInTheDocument();
    expect(screen.getByText("45 98843-2998")).toBeInTheDocument();
    expect(aiChat).toHaveBeenLastCalledWith({
      message: "45 98843-2998",
      draft: { barbers: [], services: [] },
      stage: "whatsapp",
    });
  });

  it("ao confirmar a revisão salva e chama onDone", async () => {
    const full = {
      whatsapp: "5545988432998",
      barbers: ["João"],
      services: [{ name: "Corte", price: 45, duration_minutes: 30 }],
      hours: { days: ["monday" as const], start: "09:00", end: "18:00" },
    };
    aiChat
      .mockResolvedValueOnce({ reply: "Posso salvar?", draft: full, stage: "review", quickReplies: ["Sim", "Não"], mode: "guided" })
      .mockResolvedValueOnce({ reply: "Salvando...", draft: full, stage: "done", mode: "guided" });
    applyAiDraft.mockResolvedValue({ ok: true, created: { barbers: 1, services: 1 }, next: "connect_whatsapp" });
    const onDone = vi.fn();
    render(<AiSetupChat onDone={onDone} onClose={() => {}} />);

    fireEvent.click(await screen.findByText("Sim"));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(applyAiDraft).toHaveBeenCalledWith(full);
  });

  it("voltar chama onClose", async () => {
    aiChat.mockResolvedValue({ reply: "Oi", draft: { barbers: [], services: [] }, stage: "whatsapp", mode: "guided" });
    const onClose = vi.fn();
    render(<AiSetupChat onDone={() => {}} onClose={onClose} />);
    fireEvent.click(screen.getByLabelText("Voltar ao formulário"));
    expect(onClose).toHaveBeenCalled();
    await screen.findByText("Oi");
  });
});
