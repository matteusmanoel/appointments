import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { LoadingIntro } from "./LoadingIntro";
import { INTRO_SEEN_KEY } from "@/lib/first-access-splash";

describe("LoadingIntro (modo controlado / replay)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it("reexibe mesmo após o primeiro acesso e chama onDone ao pular", () => {
    localStorage.setItem(INTRO_SEEN_KEY, "1");
    const onDone = vi.fn();
    render(<LoadingIntro open onDone={onDone} />);
    expect(screen.getByTestId("loading-intro")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("loading-intro")).not.toBeInTheDocument();
  });

  it("sem a prop open mantém a regra de primeiro acesso", () => {
    localStorage.setItem(INTRO_SEEN_KEY, "1");
    render(<LoadingIntro />);
    expect(screen.queryByTestId("loading-intro")).not.toBeInTheDocument();
  });

  it("open=false não exibe", () => {
    render(<LoadingIntro open={false} />);
    expect(screen.queryByTestId("loading-intro")).not.toBeInTheDocument();
  });
});
