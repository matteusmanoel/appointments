import { existsSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() =>
  vi.fn(async (command: {
    input: {
      Source: string;
      ReplyToAddresses?: string[];
      Message: { Body: { Text: { Data: string }; Html: { Data: string } } };
    };
  }) => {
    void command;
    return {};
  }),
);

vi.mock("@aws-sdk/client-ses", () => {
  class SESClient {
    send = send;
  }
  class SendEmailCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  return { SESClient, SendEmailCommand };
});

import { sendOnboardingEmail, sendPasswordResetEmail, sendPaymentFailedEmail } from "./ses.js";

function bodies(): string[] {
  return send.mock.calls.map(([command]) => {
    return `${command.input.Message.Body.Text.Data}\n${command.input.Message.Body.Html.Data}`;
  });
}

describe("e-mails transacionais levam o suporte novo", () => {
  beforeEach(() => {
    send.mockClear();
    process.env.FROM_EMAIL = "nao-responda@example.test";
  });

  it("boas-vindas, senha e falha de pagamento citam o WhatsApp 98843-2998 e não o número antigo", async () => {
    await sendOnboardingEmail({
      to: "dono@example.test",
      barbershopName: "Navalha Teste",
      appUrl: "https://navalhia.com",
      tempPassword: "temporaria",
      apiKey: "chave",
    });
    await sendPasswordResetEmail({
      to: "dono@example.test",
      appUrl: "https://navalhia.com",
      resetUrl: "https://navalhia.com/login?reset_token=abc",
    });
    await sendPaymentFailedEmail({
      to: "dono@example.test",
      barbershopName: "Navalha Teste",
      appUrl: "https://navalhia.com",
      graceEndsAt: new Date("2026-12-23T12:00:00.000Z"),
    });

    expect(send).toHaveBeenCalledTimes(3);
    for (const body of bodies()) {
      expect(body).toContain("(45) 98843-2998");
      expect(body).toContain("https://wa.me/5545988432998");
      expect(body).toContain("contato@navalhia.com");
      expect(body).toContain("segunda a sexta, das 7h às 20h");
      expect(body).not.toContain("5545988230845");
      expect(body).not.toContain("98823-0845");
      expect(body).not.toContain("mateusmferreira123@gmail.com");
      expect(body).not.toContain("mateusmanoelfr@gmail.com");
    }
    for (const [command] of send.mock.calls) {
      expect(command.input.Source).toBe("nao-responda@example.test");
      expect(command.input.ReplyToAddresses).toEqual(["contato@navalhia.com"]);
    }
  });

  it("sem FROM_EMAIL o remetente e o reply-to são o contato público", async () => {
    delete process.env.FROM_EMAIL;
    await sendPasswordResetEmail({
      to: "dono@example.test",
      appUrl: "https://navalhia.com",
      resetUrl: "https://navalhia.com/login?reset_token=abc",
    });
    const [command] = send.mock.calls[0];
    expect(command.input.Source).toBe("contato@navalhia.com");
    expect(command.input.ReplyToAddresses).toEqual(["contato@navalhia.com"]);
  });

  it("usa a cor índigo no botão e uma logo que existe em public/", async () => {
    await sendPasswordResetEmail({
      to: "dono@example.test",
      appUrl: "https://navalhia.com",
      resetUrl: "https://navalhia.com/login?reset_token=abc",
    });
    const html = send.mock.calls[0][0].input.Message.Body.Html.Data;
    expect(html).toContain("background-color: #4D4FEF");
    expect(html).not.toContain("#7A0C18");
    const logo = html.match(/<img src="https:\/\/navalhia\.com\/([^"]+)"/)?.[1];
    expect(logo).toBeTruthy();
    expect(existsSync(new URL(`../../../public/${logo}`, import.meta.url))).toBe(true);
  });
});
