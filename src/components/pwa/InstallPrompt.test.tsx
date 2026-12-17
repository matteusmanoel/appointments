import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { InstallPrompt } from "./InstallPrompt";

describe("InstallPrompt", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("no iPhone mostra os dois passos e some ao dispensar", () => {
    render(<InstallPrompt force variant="ios" />);
    expect(screen.getByText("1. Toque em Compartilhar")).toBeTruthy();
    expect(screen.getByText("2. Toque em Adicionar à Tela de Início")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Agora não" }));
    expect(screen.queryByTestId("pwa-install-prompt")).toBeNull();
  });

  it("no Android oferece o botão de um toque", () => {
    render(<InstallPrompt force variant="android" />);
    expect(screen.getByRole("button", { name: "Adicionar à tela de início" })).toBeTruthy();
    expect(screen.queryByText(/Compartilhar/)).toBeNull();
  });
});
