// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../messages/es.json";
import ChooseOwnPassword from "./ChooseOwnPassword";
import type { PasswordChangeResult } from "../dashboard/components/ChangePasswordForm";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

function show(onSubmit: (form: FormData) => Promise<PasswordChangeResult> = vi.fn(async () => ({ success: true }))) {
  const onSignOut = vi.fn(async () => {});
  render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <ChooseOwnPassword next="/dashboard/projects/abc" onSubmit={onSubmit} onSignOut={onSignOut} />
    </NextIntlClientProvider>,
  );
  return { onSubmit, onSignOut };
}

async function fill(next: string) {
  await userEvent.type(screen.getByLabelText("Contraseña temporal"), "CasaNordica26");
  await userEvent.type(screen.getByLabelText("Nueva contraseña"), next);
  await userEvent.type(screen.getByLabelText("Repite la nueva contraseña"), next);
  await userEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
}

describe("ChooseOwnPassword", () => {
  it("asks for the temporary password and a new one, with no way to skip it", () => {
    show();

    expect(screen.getByRole("heading", { name: "Elige tu contraseña" })).toBeInTheDocument();
    expect(screen.getByText(/la ha puesto un administrador/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar" })).not.toBeInTheDocument();
  });

  it("sends the change, then opens the page that was asked for", async () => {
    const { onSubmit } = show();

    await fill("OwnChoice2027");

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(Object.fromEntries(vi.mocked(onSubmit).mock.calls[0]![0])).toEqual({
      currentPassword: "CasaNordica26",
      newPassword: "OwnChoice2027",
    });
    await userEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    expect(replace).toHaveBeenCalledWith("/dashboard/projects/abc");
  });

  it("lets the user sign out instead", async () => {
    const { onSignOut, onSubmit } = show();

    await userEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
