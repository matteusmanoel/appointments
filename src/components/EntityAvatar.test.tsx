import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EntityAvatar, getInitials } from "./EntityAvatar";

describe("EntityAvatar", () => {
  it("gera iniciais do primeiro e último nome", () => {
    expect(getInitials("João da Silva")).toBe("JS");
    expect(getInitials("ana")).toBe("A");
    expect(getInitials("")).toBe("?");
    expect(getInitials(null)).toBe("?");
  });

  it("mostra iniciais quando não há foto", () => {
    const { container } = render(<EntityAvatar name="Carlos Souza" />);
    expect(screen.getByText("CS")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("renderiza a foto e cai para iniciais se a imagem falhar", () => {
    render(<EntityAvatar name="Carlos Souza" photoUrl="https://example.com/a.jpg" alt="Carlos Souza" />);
    const img = screen.getByRole("img", { name: "Carlos Souza" });
    expect(img).toHaveAttribute("src", "https://example.com/a.jpg");
    expect(img.className).toContain("object-cover");
    fireEvent.error(img);
    expect(screen.queryByRole("img", { name: "Carlos Souza" })).not.toBeInTheDocument();
    expect(screen.getByText("CS")).toBeInTheDocument();
  });
});

describe("EntityAvatar acessibilidade", () => {
  it("é decorativo por padrão e não altera o nome de botões", () => {
    render(
      <button type="button">
        <EntityAvatar name="João Lima" photoUrl="https://example.com/b.jpg" />
        João Lima
      </button>,
    );
    expect(screen.getByRole("button", { name: "João Lima" })).toBeInTheDocument();
  });
});
