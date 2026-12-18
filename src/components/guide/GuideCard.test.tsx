import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Sparkles } from "lucide-react";
import { GuideCard, GuideCardRow } from "./GuideCard";

describe("GuideCard", () => {
  beforeEach(() => localStorage.clear());

  it("renderiza título, dica e ação que dispara", () => {
    const onClick = vi.fn();
    render(
      <GuideCardRow>
        <GuideCard id="t1" icon={<Sparkles />} title="Título" hint="Dica curta" action={{ label: "Fazer", onClick }} />
      </GuideCardRow>,
    );
    expect(screen.getByText("Título")).toBeInTheDocument();
    expect(screen.getByText("Dica curta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fazer" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("dispensar persiste e esconde", () => {
    const { unmount } = render(<GuideCard id="t2" icon={<Sparkles />} title="Some" dismissible />);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar dica" }));
    expect(screen.queryByText("Some")).not.toBeInTheDocument();
    expect(localStorage.getItem("navalhia_guide_dismissed:t2")).toBe("1");
    unmount();
    render(<GuideCard id="t2" icon={<Sparkles />} title="Some" dismissible />);
    expect(screen.queryByText("Some")).not.toBeInTheDocument();
  });

  it("sem dismissible não mostra o botão", () => {
    render(<GuideCard id="t3" icon={<Sparkles />} title="Fixo" />);
    expect(screen.queryByRole("button", { name: "Dispensar dica" })).not.toBeInTheDocument();
  });
});
