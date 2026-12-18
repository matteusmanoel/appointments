import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { InstallPrompt } from "./InstallPrompt";

describe("InstallPrompt", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("no iPhone mostra os passos em uma linha compacta e some ao dispensar", () => {
    render(<InstallPrompt force variant="ios" />);
    expect(screen.getByText("Compartilhar")).toBeTruthy();
    expect(screen.getByText("Adicionar à Tela de Início")).toBeTruthy();
    expect(screen.getByTestId("pwa-install-prompt").className).toContain("py-2");
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    expect(screen.queryByTestId("pwa-install-prompt")).toBeNull();
  });

  it("dispensar persiste: remontar não mostra o banner de novo", () => {
    const { unmount } = render(<InstallPrompt force variant="android" />);
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    unmount();
    render(<InstallPrompt force variant="android" />);
    expect(screen.queryByTestId("pwa-install-prompt")).toBeNull();
  });

  it("no Android oferece o botão de um toque", () => {
    render(<InstallPrompt force variant="android" />);
    expect(screen.getByRole("button", { name: "Adicionar à tela de início" })).toBeTruthy();
    expect(screen.queryByText(/Compartilhar/)).toBeNull();
  });
});
