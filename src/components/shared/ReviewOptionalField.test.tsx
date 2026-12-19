import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ReviewOptionalField } from "./ReviewOptionalField";

function Harness() {
  const [v, setV] = useState("");
  return <ReviewOptionalField label="Observação" value={v} onChange={setV} />;
}

describe("ReviewOptionalField", () => {
  it("mostra vazio, permite adicionar e editar", () => {
    render(<Harness />);
    expect(screen.getByText("nenhuma")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Máquina 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Pronto" }));
    expect(screen.getByText("Máquina 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Editar" })).toBeTruthy();
  });
});
