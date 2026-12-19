import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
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
      history: [{ role: "assistant", content: "Qual o WhatsApp?" }],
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

  it("ajusta o container ao viewport visual (teclado iOS) e rola até o fim", async () => {
    const listeners: Record<string, (() => void)[]> = {};
    const vv = {
      height: 844,
      offsetTop: 0,
      addEventListener: (ev: string, cb: () => void) => {
        (listeners[ev] ??= []).push(cb);
      },
      removeEventListener: () => {},
    };
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    Object.defineProperty(window, "visualViewport", { value: vv, configurable: true });
    aiChat.mockResolvedValue({ reply: "Qual o WhatsApp?", draft: { barbers: [], services: [] }, stage: "whatsapp", mode: "guided" });
    render(<AiSetupChat onDone={() => {}} onClose={() => {}} />);
    await screen.findByText("Qual o WhatsApp?");
    const root = screen.getByTestId("ai-setup-chat");
    expect(root.className).not.toContain("inset-0");
    expect(root.style.height).toBe("844px");
    const list = screen.getByTestId("ai-setup-messages");
    expect(list.className).toContain("min-h-0");
    expect(list.className).toContain("flex-1");
    expect(list.className).toContain("overflow-y-auto");

    // Teclado abre: viewport visível encolhe e o Safari desloca a página.
    Object.defineProperty(list, "scrollHeight", { value: 1200, configurable: true });
    vv.height = 440;
    vv.offsetTop = 60;
    await act(async () => {
      listeners.resize?.forEach((cb) => cb());
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    await waitFor(() => expect(root.style.height).toBe("440px"));
    expect(root.style.transform).toBe("translateY(60px)");
    expect(root.getAttribute("data-keyboard-open")).toBe("true");
    await waitFor(() => expect(list.scrollTop).toBe(1200));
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
