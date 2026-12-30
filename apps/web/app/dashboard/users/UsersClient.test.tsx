// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/es.json";
import { UsersClient } from "./UsersClient";

vi.mock("../../actions/users", () => ({
  createUser: vi.fn(async () => null),
  updateUserRole: vi.fn(async () => ({})),
  toggleUserActive: vi.fn(async () => ({})),
  resetUserPasswordAction: vi.fn(async () => ({})),
  removeUserMfaAction: vi.fn(async () => ({})),
  updateUserPhoneAction: vi.fn(async () => ({})),
}));
const actions = await import("../../actions/users");

const laura = { id: "u-admin", name: "Laura", email: "laura@vitah.es", phone: null, role: "admin", active: true, mfaEnabled: false, createdAt: "2026-09-01T10:00:00.000Z" } as const;
const marcos = { id: "u-marcos", name: "Marcos", email: "marcos@vitah.es", phone: "+34 600 111 222", role: "viewer", active: true, mfaEnabled: false, createdAt: "2026-09-02T10:00:00.000Z" } as const;

type Row = Parameters<typeof UsersClient>[0]["users"][number];

function renderUsers(users: Row[] = [laura, marcos]) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <UsersClient users={users} currentUserId={laura.id} />
    </NextIntlClientProvider>,
  );
}

/** The table (from 768px); the phone's cards repeat each row's controls. */
const table = () => within(screen.getByRole("table"));
const cardOf = (name: string) => within(within(screen.getByRole("list")).getByText(name).closest("li")!);

const openReset = async () => {
  await userEvent.click(table().getByRole("button", { name: "Restablecer contraseña de Marcos" }));
  return within(await screen.findByRole("dialog", { name: "Nueva contraseña para Marcos" }));
};

beforeEach(() => {
  vi.mocked(actions.resetUserPasswordAction).mockReset().mockResolvedValue({});
  vi.mocked(actions.removeUserMfaAction).mockReset().mockResolvedValue({});
});

describe("the Users page: resetting a password", () => {
  it("offers it on every row but the admin's own", () => {
    renderUsers();

    expect(table().getByRole("button", { name: "Restablecer contraseña de Marcos" })).toBeEnabled();
    const own = table().getByRole("button", { name: "Restablecer contraseña de Laura" });
    expect(own).toBeDisabled();
    expect(own).toHaveAttribute("title", "Tu propia contraseña se cambia desde Ajustes › Cambiar contraseña.");
  });

  it("sets the password the admin types and says whose sessions were closed", async () => {
    renderUsers();
    const dialog = await openReset();
    expect(dialog.getByLabelText("Nueva contraseña")).toHaveAccessibleDescription(
      "Mínimo 10 caracteres, con al menos una mayúscula y un número.",
    );
    expect(dialog.getByText(/no se volverá a mostrar/)).toBeInTheDocument();

    await userEvent.type(dialog.getByLabelText("Nueva contraseña"), "CasaNordica26");
    await userEvent.click(dialog.getByRole("button", { name: "Restablecer contraseña" }));

    await waitFor(() => expect(actions.resetUserPasswordAction).toHaveBeenCalledTimes(1));
    const [userId, form] = vi.mocked(actions.resetUserPasswordAction).mock.calls[0]!;
    expect(userId).toBe(marcos.id);
    expect(Object.fromEntries(form)).toEqual({ password: "CasaNordica26" });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Contraseña de Marcos restablecida. Sus sesiones se han cerrado y, al entrar, tendrá que elegir una propia.",
    );
    // Closed, and the password is nowhere on the page.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.body).not.toHaveTextContent("CasaNordica26");
  });

  it("holds a password outside the policy back", async () => {
    renderUsers();
    const dialog = await openReset();

    await userEvent.type(dialog.getByLabelText("Nueva contraseña"), "casanordica26");
    await userEvent.click(dialog.getByRole("button", { name: "Restablecer contraseña" }));

    expect(dialog.getByRole("alert")).toHaveTextContent("La contraseña no cumple los requisitos");
    expect(actions.resetUserPasswordAction).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and stays open", async () => {
    vi.mocked(actions.resetUserPasswordAction).mockResolvedValue({ error: "forbidden" });
    renderUsers();
    const dialog = await openReset();

    await userEvent.type(dialog.getByLabelText("Nueva contraseña"), "CasaNordica26");
    await userEvent.click(dialog.getByRole("button", { name: "Restablecer contraseña" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent("Solo los administradores pueden gestionar usuarios.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("closes without changing anything on Cancelar", async () => {
    renderUsers();
    const dialog = await openReset();

    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(actions.resetUserPasswordAction).not.toHaveBeenCalled();
  });

  it("asks for a password within the policy for a new user, and folds the form away on Cancelar", async () => {
    renderUsers();
    expect(screen.getByRole("heading", { level: 1, name: "Usuarios" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));

    const password = screen.getByLabelText("Contraseña temporal");
    expect(password).toHaveAttribute("minlength", "10");
    expect(password).toHaveAccessibleDescription("Mínimo 10 caracteres, con al menos una mayúscula y un número.");

    const form = within(screen.getByRole("form", { name: "Nuevo usuario" }));
    expect(form.getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancelar", "Crear usuario"]);
    await userEvent.click(form.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Contraseña temporal")).not.toBeInTheDocument();
  });
});

describe("the Users page: two-step verification", () => {
  const withMfa = [
    { ...laura, mfaEnabled: true },
    { ...marcos, mfaEnabled: true },
    { id: "u-ines", name: "Inés", email: "ines@vitah.es", phone: null, role: "manager", active: true, mfaEnabled: false, createdAt: "2026-09-03T10:00:00.000Z" },
  ] satisfies Row[];
  const rowOf = (name: string) => within(screen.getByRole("cell", { name }).closest("tr")!);
  const openRemove = async () => {
    await userEvent.click(table().getByRole("button", { name: "Quitar verificación en dos pasos de Marcos" }));
    return within(await screen.findByRole("alertdialog", { name: "¿Quitar la verificación en dos pasos de Marcos?" }));
  };

  it("shows who has it on", () => {
    renderUsers(withMfa);

    expect(screen.getByRole("columnheader", { name: "2 pasos" })).toBeInTheDocument();
    expect(rowOf("Marcos").getByText("Activada")).toBeInTheDocument();
    expect(rowOf("Inés").queryByText("Activada")).not.toBeInTheDocument();
    expect(rowOf("Inés").getByText("No")).toBeInTheDocument();
  });

  it("offers removing it only where it is on, and never the admin's own", () => {
    renderUsers(withMfa);

    expect(table().getByRole("button", { name: "Quitar verificación en dos pasos de Marcos" })).toBeEnabled();
    expect(table().queryByRole("button", { name: "Quitar verificación en dos pasos de Inés" })).not.toBeInTheDocument();
    const own = table().getByRole("button", { name: "Quitar verificación en dos pasos de Laura" });
    expect(own).toBeDisabled();
    expect(own).toHaveAttribute(
      "title",
      "Tu propia verificación en dos pasos se desactiva desde Ajustes › Verificación en dos pasos.",
    );
  });

  it("asks first, then removes it and says whose sessions were closed", async () => {
    renderUsers(withMfa);
    const dialog = await openRemove();
    expect(dialog.getByText(/ha perdido el móvil/)).toBeInTheDocument();
    expect(dialog.getByText(/se cerrarán todas sus sesiones/)).toBeInTheDocument();
    expect(actions.removeUserMfaAction).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole("button", { name: "Quitar verificación en dos pasos" }));

    await waitFor(() => expect(actions.removeUserMfaAction).toHaveBeenCalledExactlyOnceWith(marcos.id));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Verificación en dos pasos de Marcos quitada. Sus sesiones se han cerrado.",
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("does nothing on Cancelar", async () => {
    renderUsers(withMfa);
    const dialog = await openRemove();

    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(actions.removeUserMfaAction).not.toHaveBeenCalled();
  });

  it.each([
    ["forbidden", "Solo los administradores pueden gestionar usuarios."],
    ["mfa_not_enabled", "Este usuario no tiene activada la verificación en dos pasos."],
    ["not_found", "Usuario no encontrado."],
  ])("shows the server's refusal %s and stays open", async (error, text) => {
    vi.mocked(actions.removeUserMfaAction).mockResolvedValue({ error });
    renderUsers(withMfa);
    const dialog = await openRemove();

    await userEvent.click(dialog.getByRole("button", { name: "Quitar verificación en dos pasos" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("the Users page: deactivating a user", () => {
  beforeEach(() => {
    vi.mocked(actions.toggleUserActive).mockReset().mockResolvedValue({});
  });

  const askToDeactivate = async () => {
    const row = within(screen.getByRole("cell", { name: "Marcos" }).closest("tr")!);
    await userEvent.click(row.getByRole("button", { name: "Desactivar" }));
    return within(await screen.findByRole("alertdialog", { name: "¿Desactivar a Marcos?" }));
  };

  it("asks first, saying their sessions end, then deactivates", async () => {
    renderUsers();
    const dialog = await askToDeactivate();
    expect(dialog.getByText(/No podrá entrar en el portal y se cierran todas sus sesiones/)).toBeInTheDocument();
    expect(actions.toggleUserActive).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole("button", { name: "Desactivar usuario" }));

    await waitFor(() => expect(actions.toggleUserActive).toHaveBeenCalledExactlyOnceWith(marcos.id, false));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("does nothing on Cancelar, and shows a refusal in the dialog", async () => {
    vi.mocked(actions.toggleUserActive).mockResolvedValue({ error: "last_admin" });
    renderUsers();
    let dialog = await askToDeactivate();
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(actions.toggleUserActive).not.toHaveBeenCalled();

    dialog = await askToDeactivate();
    await userEvent.click(dialog.getByRole("button", { name: "Desactivar usuario" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("La organización debe tener al menos un administrador activo.");
  });

  it("activates an inactive user straight away: nothing is lost", async () => {
    renderUsers([laura, { ...marcos, active: false }]);
    await userEvent.click(table().getByRole("button", { name: "Activar" }));
    expect(actions.toggleUserActive).toHaveBeenCalledWith(marcos.id, true);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("the Users page: a staff user's phone", () => {
  beforeEach(() => {
    vi.mocked(actions.updateUserPhoneAction).mockReset().mockResolvedValue({});
  });

  it("shows each one's phone and saves the one the admin types", async () => {
    renderUsers();
    expect(table().getByText("+34 600 111 222")).toBeInTheDocument();

    await userEvent.click(table().getByRole("button", { name: "Cambiar el teléfono de Marcos" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Teléfono de Marcos" }));
    const input = dialog.getByLabelText("Teléfono");
    expect(input).toHaveValue("+34 600 111 222");
    await userEvent.clear(input);
    await userEvent.type(input, "942 000 000");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(actions.updateUserPhoneAction).toHaveBeenCalledTimes(1));
    const [userId, form] = vi.mocked(actions.updateUserPhoneAction).mock.calls[0]!;
    expect(userId).toBe(marcos.id);
    expect(Object.fromEntries(form)).toEqual({ phone: "942 000 000" });
    expect(await screen.findByRole("status")).toHaveTextContent("Teléfono de Marcos guardado.");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the dialog open with the refusal", async () => {
    vi.mocked(actions.updateUserPhoneAction).mockResolvedValue({ error: "invalid_phone" });
    renderUsers();
    await userEvent.click(table().getByRole("button", { name: "Cambiar el teléfono de Laura" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Teléfono de Laura" }));
    await userEvent.type(dialog.getByLabelText("Teléfono"), "abc");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent("Introduce un teléfono válido.");
  });
});

describe("the Users page on a phone", () => {
  it("shows each user as a card with their details and every action of their row", async () => {
    vi.mocked(actions.updateUserRole).mockClear();
    renderUsers([laura, { ...marcos, mfaEnabled: true }]);
    const card = cardOf("Marcos");

    expect(card.getByText("marcos@vitah.es")).toBeInTheDocument();
    expect(card.getByText("+34 600 111 222")).toBeInTheDocument();
    expect(card.getByText("Visor", { selector: "span" })).toBeInTheDocument();
    expect(card.getByText("Activo")).toBeInTheDocument();
    expect(card.getByText("Activada")).toBeInTheDocument();
    expect(card.getByRole("button", { name: "Cambiar el teléfono de Marcos" })).toBeEnabled();
    expect(card.getByRole("button", { name: "Quitar verificación en dos pasos de Marcos" })).toBeEnabled();
    expect(card.getByRole("button", { name: "Restablecer contraseña de Marcos" })).toBeEnabled();
    expect(card.getByRole("button", { name: "Desactivar" })).toBeEnabled();
    expect(cardOf("Laura").getByRole("combobox", { name: "Rol" })).toBeDisabled();

    await userEvent.selectOptions(card.getByRole("combobox", { name: "Rol" }), "manager");
    expect(actions.updateUserRole).toHaveBeenCalledWith(marcos.id, "manager");
  });
});
