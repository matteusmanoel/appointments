import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ReviewNotesField } from "./ReviewNotesField";

function Harness({ initial = "" }: { initial?: string }) {
  const [v, setV] = useState(initial);
  return <ReviewNotesField value={v} onChange={setV} />;
}

describe("ReviewNotesField", () => {
  it("mostra 'nenhuma' e revela o campo ao clicar em Adicionar", () => {
    render(<Harness />);
    expect(screen.getByText("nenhuma")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar observação" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Observação" }), { target: { value: "Prefere tesoura" } });
    fireEvent.click(screen.getByRole("button", { name: "Pronto" }));
    expect(screen.getByText("Prefere tesoura")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar observação" })).toBeInTheDocument();
  });
});
