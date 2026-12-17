import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthProfile } from "@/lib/api";

vi.hoisted(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const { me, setFirstPassword } = vi.hoisted(() => ({
  me: vi.fn(),
  setFirstPassword: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    authApi: {
      ...actual.authApi,
      me: (...args: unknown[]) => me(...args),
      setFirstPassword: (...args: unknown[]) => setFirstPassword(...args),
    },
  };
});

import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { ChangePasswordModal } from "./ChangePasswordModal";

const baseProfile: AuthProfile = {
  id: "p1",
  email: "mateus@example.com",
  barbershop_id: "b1",
  role: "admin",
  must_change_password: true,
};

function Harness() {
  const { profile } = useAuth();
  return (
    <>
      <ChangePasswordModal open={!!profile?.must_change_password} />
      <div data-testid="flag">{profile?.must_change_password ? "yes" : "no"}</div>
    </>
  );
}

describe("Altere sua senha", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("token", "jwt-1");
    localStorage.setItem("profile", JSON.stringify(baseProfile));
    me.mockReset();
    setFirstPassword.mockReset();
  });

  it("localStorage antigo não abre o modal quando o /me diz que a senha já foi definida", async () => {
    me.mockResolvedValue({ ...baseProfile, must_change_password: false });
    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>,
    );
    await waitFor(() => expect(me).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("flag")).toHaveTextContent("no"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.parse(localStorage.getItem("profile") || "{}").must_change_password).toBe(false);
  });

  it("fecha o modal na hora e não reabre com um /me antigo", async () => {
    let releaseStale: (profile: AuthProfile) => void = () => {};
    const stale = new Promise<AuthProfile>((resolve) => {
      releaseStale = resolve;
    });
    let calls = 0;
    me.mockImplementation(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve({ ...baseProfile, must_change_password: true });
      if (calls === 2) return stale;
      return Promise.resolve({ ...baseProfile, must_change_password: false });
    });
    setFirstPassword.mockResolvedValue(undefined);

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>,
    );

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(me).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("flag")).toHaveTextContent("yes");

    fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: "senha-nova-1" } });
    fireEvent.change(screen.getByLabelText("Confirmar nova senha"), { target: { value: "senha-nova-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Alterar senha" }));

    await waitFor(() => expect(screen.getByTestId("flag")).toHaveTextContent("no"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setFirstPassword).toHaveBeenCalledWith("senha-nova-1");

    releaseStale({ ...baseProfile, must_change_password: true });
    await waitFor(() => expect(me.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(screen.getByTestId("flag")).toHaveTextContent("no");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.parse(localStorage.getItem("profile") || "{}").must_change_password).toBe(false);
  });
});
