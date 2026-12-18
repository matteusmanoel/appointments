import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { PasswordRecoveryDialog } from "./PasswordRecoveryDialog";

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
  InputOTP: ({ value, onChange, maxLength }: { value: string; onChange: (v: string) => void; maxLength: number }) => (
    <input aria-label="Código" value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} />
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

  it("WhatsApp é o método principal e avança para a tela de código", async () => {
    requestOtp.mockResolvedValue({ sent: true, channel: "whatsapp", destination_mask: "+55 ••• ••2998" });
    render(
      <PasswordRecoveryDialog open onOpenChange={() => {}} initialEmail="dono@example.com" />,
    );

    expect(screen.getByText("Receber código no WhatsApp")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Receber código no WhatsApp"));

    await waitFor(() => {
      expect(requestOtp).toHaveBeenCalledWith("dono@example.com", "whatsapp");
      expect(screen.getByText("Digite o código")).toBeInTheDocument();
    });
    expect(screen.getByText(/no WhatsApp/)).toBeInTheDocument();
  });

  it("permite escolher e-mail como método secundário", async () => {
    requestOtp.mockResolvedValue({ sent: true, channel: "email", destination_mask: "d••@example.com" });
    render(<PasswordRecoveryDialog open onOpenChange={() => {}} initialEmail="dono@example.com" />);

    fireEvent.click(screen.getByText("Receber por e-mail"));
    await waitFor(() => {
      expect(requestOtp).toHaveBeenCalledWith("dono@example.com", "email");
      expect(screen.getByText(/por e-mail/)).toBeInTheDocument();
    });
  });
});
