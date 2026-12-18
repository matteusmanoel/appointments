import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MobileCreateButton } from "./MobileCreateButton";

describe("MobileCreateButton", () => {
  it("fica acima da bottombar (altura da nav + safe-area) e acima dela no z-index", () => {
    const onClick = vi.fn();
    render(<MobileCreateButton label="Novo agendamento" onClick={onClick} />);
    const btn = screen.getByRole("button", { name: "Novo agendamento" });
    expect(btn.className).toContain("bottom-[calc(var(--mobile-bottom-nav-h)+1rem+env(safe-area-inset-bottom))]");
    expect(btn.className).toContain("z-[45]");
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalled();
  });
});
