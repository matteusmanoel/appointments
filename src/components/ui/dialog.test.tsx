import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "./alert-dialog";

const MOBILE_ANCHOR = [
  "max-md:bottom-0",
  "max-md:top-auto",
  "max-md:translate-y-0",
  "max-md:rounded-t-3xl",
  "max-md:rounded-b-none",
  "max-md:max-w-none",
  "max-md:w-full",
  "max-md:data-[state=open]:slide-in-from-bottom-full",
];
const DESKTOP_CENTER = ["left-[50%]", "top-[50%]", "translate-x-[-50%]", "translate-y-[-50%]", "rounded-2xl"];

describe("DialogContent (bottom-sheet no mobile, modal no desktop)", () => {
  it("ancora na base com puxador no mobile e mantém o modal centralizado no desktop", () => {
    render(
      <Dialog open>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>Detalhes</DialogTitle>
          <DialogDescription>Descrição</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog");
    for (const c of [...MOBILE_ANCHOR, ...DESKTOP_CENTER]) expect(dialog.className).toContain(c);
    // Override de largura no desktop continua valendo.
    expect(dialog.className).toContain("sm:max-w-md");
    const handle = screen.getByTestId("sheet-handle");
    expect(handle.className).toContain("md:hidden");
    expect(handle.firstElementChild?.className).toContain("h-1.5 w-10 rounded-full bg-muted-foreground/30");
    const close = screen.getByRole("button", { name: "Fechar" });
    expect(close.className).toContain("max-md:h-10");
    expect(close.className).toContain("max-md:bg-secondary/80");
  });

  it("publica a safe-area para os rodapés no mobile e respeita hideHandle", () => {
    const original = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    try {
      render(
        <Dialog open>
          <DialogContent hideHandle>
            <DialogTitle>Sem puxador</DialogTitle>
            <DialogDescription>x</DialogDescription>
          </DialogContent>
        </Dialog>,
      );
      const dialog = screen.getByRole("dialog");
      expect(dialog.style.getPropertyValue("--sheet-safe-bottom")).toBe("env(safe-area-inset-bottom)");
      expect(screen.queryByTestId("sheet-handle")).toBeNull();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: original });
    }
  });
});

describe("AlertDialogContent (bottom-sheet no mobile, modal no desktop)", () => {
  it("ancora na base com puxador e botões empilhados confortáveis", () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Excluir?</AlertDialogTitle>
          <AlertDialogDescription>Não dá para desfazer.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const dialog = screen.getByRole("alertdialog");
    for (const c of [...MOBILE_ANCHOR, ...DESKTOP_CENTER]) expect(dialog.className).toContain(c);
    expect(screen.getByTestId("sheet-handle")).toBeInTheDocument();
    for (const name of ["Cancelar", "Excluir"]) {
      const btn = screen.getByRole("button", { name });
      expect(btn.className).toContain("max-md:min-h-11");
      expect(btn.className).toContain("max-md:rounded-full");
      expect(btn.className).toContain("max-md:w-full");
    }
  });
});
