import { forwardRef } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PasswordRecoveryDialog, isPlausibleBrPhone } from "./PasswordRecoveryDialog";

const requestOtp = vi.fn();
const verifyOtp = vi.fn();

vi.mock("@/lib/api", () => ({
  get authApi() {
    return { requestOtp, verifyOtp };
  },
}));

// input-otp agenda timers internos que disparam depois do teardown do jsdom ("window is not defined").
// Um input simples preserva o contrato (value/onChange) sem timers.
vi.mock("@/components/ui/input-otp", () => ({
  InputOTP: forwardRef<HTMLInputElement, { value: string; onChange: (v: string) => void; maxLength: number }>(
    ({ value, onChange, maxLength }, ref) => (
      <input ref={ref} aria-label="Código" value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
    ),
  ),
  InputOTPGroup: () => null,
  InputOTPSlot: () => null,
}));

vi.mock("@/lib/toast-helpers", () => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

describe("PasswordRecoveryDialog", () => {
  beforeEach(() => {
    requestOtp.mockReset();
    verifyOtp.mockReset();
  });

  it("pede o número de WhatsApp vinculado à conta (input tel) e explica o código de 6 dígitos válido por 10 minutos", () => {
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);
    const input = screen.getByLabelText("WhatsApp vinculado à conta") as HTMLInputElement;
    expect(input.type).toBe("tel");
    expect(input.getAttribute("inputmode")).toBe("tel");
    expect(screen.getByText(/número de WhatsApp vinculado à sua conta/)).toBeInTheDocument();
    expect(screen.getByText(/código de 6 dígitos no WhatsApp, válido por 10 minutos/)).toBeInTheDocument();
    expect(screen.queryByLabelText("E-mail da conta")).not.toBeInTheDocument();
  });

  it("WhatsApp: envia o número com máscara, avança para o código e verifica pelo mesmo número", async () => {
    requestOtp.mockResolvedValue({ sent: true, channel: "whatsapp", destination_mask: "+55 ••• ••••" });
    verifyOtp.mockResolvedValue(undefined);
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);

    fireEvent.change(screen.getByLabelText("WhatsApp vinculado à conta"), { target: { value: "45988432998" } });
    expect((screen.getByLabelText("WhatsApp vinculado à conta") as HTMLInputElement).value).toBe("(45) 98843-2998");
    fireEvent.click(screen.getByText("Receber código no WhatsApp"));

    await waitFor(() => {
      expect(requestOtp).toHaveBeenCalledWith({ phone: "(45) 98843-2998" }, "whatsapp");
      expect(screen.getByText("Digite o código")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "449195" } });
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "novaSenha123" } });
    fireEvent.click(screen.getByText("Salvar nova senha"));
    await waitFor(() => {
      expect(verifyOtp).toHaveBeenCalledWith({ phone: "(45) 98843-2998" }, "449195", "novaSenha123");
    });
  });

  it("não chama a API com número incompleto", async () => {
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);
    fireEvent.change(screen.getByLabelText("WhatsApp vinculado à conta"), { target: { value: "4599" } });
    fireEvent.click(screen.getByText("Receber código no WhatsApp"));
    await new Promise((r) => setTimeout(r, 20));
    expect(requestOtp).not.toHaveBeenCalled();
  });

  it("permite escolher e-mail como método secundário e verifica pelo e-mail", async () => {
    requestOtp.mockResolvedValue({ sent: true, channel: "email", destination_mask: "d••@example.com" });
    verifyOtp.mockResolvedValue(undefined);
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} initialEmail="dono@example.com" />);

    fireEvent.click(screen.getByText("Receber por e-mail"));
    fireEvent.click(screen.getByText("Enviar código por e-mail"));
    await waitFor(() => {
      expect(requestOtp).toHaveBeenCalledWith({ email: "dono@example.com" }, "email");
      expect(screen.getByText(/por e-mail/)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "novaSenha123" } });
    fireEvent.click(screen.getByText("Salvar nova senha"));
    await waitFor(() => {
      expect(verifyOtp).toHaveBeenCalledWith({ email: "dono@example.com" }, "123456", "novaSenha123");
    });
  });

  const fillPhoneAndSend = () => {
    fireEvent.change(screen.getByLabelText("WhatsApp vinculado à conta"), { target: { value: "45988432998" } });
    fireEvent.click(screen.getByText("Receber código no WhatsApp"));
  };

  it("404 mantém na primeira etapa com mensagem específica", async () => {
    requestOtp.mockRejectedValue(Object.assign(new Error("x"), { status: 404, code: "ACCOUNT_NOT_FOUND" }));
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);
    fillPhoneAndSend();
    expect(await screen.findByText(/Não encontramos uma conta com esse número/)).toBeInTheDocument();
    expect(screen.queryByText("Digite o código")).not.toBeInTheDocument();
  });

  it("409 orienta recuperar pelo e-mail e não avança", async () => {
    requestOtp.mockRejectedValue(Object.assign(new Error("x"), { status: 409, code: "AMBIGUOUS_PHONE" }));
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);
    fillPhoneAndSend();
    expect(await screen.findByText(/mais de uma conta/)).toBeInTheDocument();
    expect(screen.queryByText("Digite o código")).not.toBeInTheDocument();
  });

  it("429 mostra mensagem de limite", async () => {
    requestOtp.mockRejectedValue(Object.assign(new Error("x"), { status: 429, code: "OTP_RATE_LIMITED" }));
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);
    fillPhoneAndSend();
    expect(await screen.findByText(/Muitas tentativas/)).toBeInTheDocument();
    expect(screen.queryByText("Digite o código")).not.toBeInTheDocument();
  });

  it("sucesso avança, confirma o envio e foca o código; reenviar limpa e refoca", async () => {
    requestOtp.mockResolvedValue({ sent: true, channel: "whatsapp", destination_mask: "+55 ••• ••••" });
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} />);
    fillPhoneAndSend();
    expect(await screen.findByText(/Enviamos um código de 6 dígitos para o seu WhatsApp/)).toBeInTheDocument();
    const otp = screen.getByLabelText("Código") as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(otp));

    fireEvent.change(otp, { target: { value: "123456" } });
    (screen.getByLabelText("Nova senha") as HTMLInputElement).focus();
    fireEvent.click(screen.getByText("Reenviar código"));
    await waitFor(() => {
      expect(requestOtp).toHaveBeenCalledTimes(2);
      expect((screen.getByLabelText("Código") as HTMLInputElement).value).toBe("");
      expect(document.activeElement).toBe(screen.getByLabelText("Código"));
    });
  });

  it("isPlausibleBrPhone aceita com/sem 55 e com/sem nono dígito", () => {
    expect(isPlausibleBrPhone("(45) 98843-2998")).toBe(true);
    expect(isPlausibleBrPhone("+55 45 98843-2998")).toBe(true);
    expect(isPlausibleBrPhone("4588432998")).toBe(true);
    expect(isPlausibleBrPhone("4599")).toBe(false);
  });
});
