import { act, fireEvent, render as renderRtl, screen } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectTab } from "./ConnectTab";

vi.hoisted(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function render(ui: React.ReactElement) {
  return renderRtl(<TooltipProvider>{ui}</TooltipProvider>);
}

type Props = React.ComponentProps<typeof ConnectTab>;

function props(over: Partial<Props> = {}): Props {
  return {
    loading: false,
    connection: null,
    statusData: null,
    usage: null,
    webhookWarning: "",
    testTo: "",
    setTestTo: () => {},
    testText: "",
    setTestText: () => {},
    whatsappPhone: "",
    setWhatsappPhone: () => {},
    onAssume: () => {},
    onResume: () => {},
    onStart: () => {},
    onDisconnect: () => {},
    onSendTest: () => {},
    portalLoading: false,
    canUseWhatsApp: true,
    assumePending: false,
    resumePending: false,
    startPending: false,
    disconnectPending: false,
    sendTestPending: false,
    formatPhoneBR: (v) => v ?? "",
    parsePhoneBR: (v) => v.replace(/\D/g, ""),
    hasAcceptedPolicy: true,
    barbershopId: "b1",
    connectionTimeoutSeconds: 10,
    ...over,
  } as Props;
}

describe("ConnectTab: escolha do app e campo de número (A12)", () => {
  it("tem a pergunta «Qual app você usa?» e o campo de número com label visível", () => {
    render(<ConnectTab {...props()} />);
    expect(screen.getByText("Qual app você usa no celular?")).toBeTruthy();
    expect(screen.getByLabelText(/Número do WhatsApp \(opcional\)/)).toBeTruthy();
  });

  it("escolher WhatsApp comum troca o texto dos passos sem bloquear a conexão", () => {
    const onStart = vi.fn();
    render(<ConnectTab {...props({ onStart })} />);
    fireEvent.click(screen.getByLabelText("WhatsApp comum (pessoal)"));
    expect(screen.getByText(/Funciona também com o WhatsApp comum/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Conectar WhatsApp/ }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});

describe("ConnectTab: estado ao vivo da Evolution", () => {
  it("não mostra Conectado quando o banco diz conectado e a Evolution já caiu", () => {
    render(
      <ConnectTab
        {...props({
          connection: { connected: true, status: "connected" },
          statusData: { status: "disconnected", connected: false },
        })}
      />,
    );
    expect(screen.getByText("Desconectado")).toBeTruthy();
    expect(screen.queryByText("Conectado")).toBeNull();
  });
});

describe("ConnectTab: contagem regressiva só depois que o QR aparece", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sem QR a barra não anda; com QR conta; ao zerar avisa e o aviso fica", () => {
    const onExpired = vi.fn();
    const base = props({ pairingActive: true, onPairingExpired: onExpired, connectionTimeoutSeconds: 10 });
    const { rerender } = render(<ConnectTab {...base} />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("10s")).toBeTruthy(); // sem QR: tempo cheio
    expect(onExpired).not.toHaveBeenCalled();

    rerender(
      <TooltipProvider>
        <ConnectTab {...base} statusData={{ qr: "AAAA" }} />
      </TooltipProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByText("10s")).toBeNull();
    expect(onExpired).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(7000);
    });
    expect(onExpired).toHaveBeenCalledTimes(1);
    // o aviso de tempo esgotado não some em 8 s
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(screen.getByText(/O tempo de pareamento acabou/)).toBeTruthy();
  });
});

describe("ConnectTab: texto de uso com saída de upgrade", () => {
  it("no teto mostra o aviso e o link «Faça upgrade» para os planos", () => {
    render(
      <ConnectTab
        {...props({
          connection: { connected: true },
          usage: { used: 1000, limit: 500, softExceeded: true, hardExceeded: true },
        })}
      />,
    );
    expect(
      screen.getByText(
        /Limite de IA atingido: o atendimento automático parou de responder seus clientes até o próximo ciclo\. Responda manualmente ou faça upgrade\./,
      ),
    ).toBeTruthy();
    const link = screen.getByRole("link", { name: /Faça upgrade/i });
    expect(link.getAttribute("href")).toBe("/app/planos");
  });

  it("em 80% também oferece «Faça upgrade» para evitar bloqueio", () => {
    render(
      <ConnectTab
        {...props({
          connection: { connected: true },
          usage: {
            used: 400,
            limit: 500,
            softExceeded: false,
            hardExceeded: false,
            thresholdExceeded: true,
            thresholdPct: 80,
          },
        })}
      />,
    );
    expect(screen.getByText(/Uso de IA em 80%/)).toBeTruthy();
    expect(screen.getByText(/para evitar bloqueio/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Faça upgrade/i }).getAttribute("href")).toBe("/app/planos");
  });
});

describe("ConnectTab: pareamento QR ou código", () => {
  it("envia o número brasileiro com DDI 55", () => {
    const onStart = vi.fn();
    render(<ConnectTab {...props({ onStart, whatsappPhone: "45988230845" })} />);
    fireEvent.click(screen.getByRole("button", { name: /Conectar WhatsApp/ }));
    expect(onStart).toHaveBeenCalledWith("5545988230845");
  });

  it("não mostra QR e código ao mesmo tempo", () => {
    render(
      <ConnectTab
        {...props({
          pairingActive: true,
          statusData: { qr: "AAAA", pairingCode: "5G11-TJJG" },
        })}
      />,
    );
    expect(screen.getByAltText(/QR Code/)).toBeTruthy();
    expect(screen.queryByText("5G11-TJJG")).toBeNull();
  });

  it("com número informado, mostra só o código", () => {
    const onStart = vi.fn();
    const view = render(<ConnectTab {...props({ onStart, whatsappPhone: "45988230845" })} />);
    fireEvent.click(screen.getByRole("button", { name: /Conectar WhatsApp/ }));
    view.rerender(
      <TooltipProvider>
        <ConnectTab
          {...props({
            onStart,
            whatsappPhone: "45988230845",
            pairingActive: true,
            statusData: { qr: "AAAA", pairingCode: "5G11-TJJG" },
          })}
        />
      </TooltipProvider>,
    );
    expect(screen.getByText("5G11-TJJG")).toBeTruthy();
    expect(screen.queryByAltText(/QR Code/)).toBeNull();
  });
});
