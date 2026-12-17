// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ClientListItem } from "@repo/core/contract";
import messages from "../../../../messages/es.json";
import ClientForm from "./ClientForm";
import ClientList from "./ClientList";

// The views are pure: they take data and callbacks, so no mocks are needed.

function wrap(ui: ReactNode) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
      {ui}
    </NextIntlClientProvider>,
  );
}

const ana: ClientListItem = {
  id: "client-1",
  email: "ana@example.com",
  firstName: "Ana",
  surnames: "García López",
  dateOfBirth: "1985-04-12",
  address: "Calle del Sol 5",
  phone: "+34 600 123 456",
  active: true,
  createdAt: "2026-09-01T10:00:00.000Z",
  deletionRequestedAt: null,
};

describe("ClientForm", () => {
  it("submits every field to the action", async () => {
    const action = vi.fn();
    wrap(<ClientForm action={action} pending={false} onCancel={() => {}} />);

    await userEvent.type(screen.getByLabelText("Nombre"), "Ana");
    await userEvent.type(screen.getByLabelText("Apellidos"), "García López");
    await userEvent.type(screen.getByLabelText("Fecha de nacimiento"), "1985-04-12");
    await userEvent.type(screen.getByLabelText("Teléfono"), "+34 600 123 456");
    await userEvent.type(screen.getByLabelText("Dirección"), "Calle del Sol 5");
    await userEvent.type(screen.getByLabelText("Email"), "ana@example.com");
    await userEvent.type(screen.getByLabelText("Contraseña de la app"), "client-pass");
    await userEvent.click(screen.getByRole("button", { name: "Crear cliente" }));

    expect(action).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(action.mock.calls[0]![0] as FormData)).toEqual({
      firstName: "Ana",
      surnames: "García López",
      dateOfBirth: "1985-04-12",
      phone: "+34 600 123 456",
      address: "Calle del Sol 5",
      email: "ana@example.com",
      password: "client-pass",
    });
  });

  it("shows a translated error", () => {
    wrap(<ClientForm action={vi.fn()} pending={false} error="email_exists" onCancel={() => {}} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Este email ya está en uso.");
  });
});

describe("ClientList", () => {
  it("shows the client's details in the table and, for phones, in a card", () => {
    wrap(<ClientList clients={[ana]} onSetPassword={() => {}} onClearDeletionRequest={() => {}} onSetActive={() => {}} />);

    for (const view of [within(screen.getByRole("table")), within(screen.getByRole("list"))]) {
      expect(view.getByText("Ana García López")).toBeInTheDocument();
      expect(view.getByText("ana@example.com")).toBeInTheDocument();
      expect(view.getByText("+34 600 123 456")).toBeInTheDocument();
      expect(view.getByText("Calle del Sol 5")).toBeInTheDocument();
      expect(view.getByText("Activo")).toBeInTheDocument();
      expect(view.getByRole("button", { name: "Cambiar contraseña de Ana García López" })).toBeInTheDocument();
    }
  });

  it("asks to set the password of the chosen client", async () => {
    const onSetPassword = vi.fn();
    wrap(<ClientList clients={[ana]} onSetPassword={onSetPassword} onClearDeletionRequest={() => {}} onSetActive={() => {}} />);

    await userEvent.click(
      within(screen.getByRole("table")).getByRole("button", { name: "Cambiar contraseña de Ana García López" }),
    );
    await userEvent.click(
      within(screen.getByRole("list")).getByRole("button", { name: "Cambiar contraseña de Ana García López" }),
    );

    expect(onSetPassword).toHaveBeenCalledTimes(2);
    expect(onSetPassword).toHaveBeenCalledWith(ana);
  });

  it("marks a client who asked for their account to be deleted, with the date, and offers to mark it handled", async () => {
    const onClear = vi.fn();
    const luis = { ...ana, id: "client-2", firstName: "Luis", deletionRequestedAt: "2026-11-12T09:30:00.000Z" };
    wrap(<ClientList clients={[ana, luis]} onSetPassword={() => {}} onClearDeletionRequest={onClear} onSetActive={() => {}} />);

    for (const view of [within(screen.getByRole("table")), within(screen.getByRole("list"))]) {
      expect(view.getAllByText(/^Baja solicitada · /)).toHaveLength(1);
      expect(view.getByText("Baja solicitada · 12 nov 2026")).toBeInTheDocument();
      expect(view.queryByRole("button", { name: "Marcar como atendida la baja de Ana García López" })).toBeNull();
    }

    await userEvent.click(
      within(screen.getByRole("list")).getByRole("button", { name: "Marcar como atendida la baja de Luis García López" }),
    );

    expect(onClear).toHaveBeenCalledWith(luis);
  });

  it("offers to close an active account, and to reopen a closed one (whose password can't be set)", async () => {
    const onSetActive = vi.fn();
    const luis = { ...ana, id: "client-2", firstName: "Luis", active: false };
    wrap(<ClientList clients={[ana, luis]} onSetPassword={() => {}} onClearDeletionRequest={() => {}} onSetActive={onSetActive} />);

    for (const view of [within(screen.getByRole("table")), within(screen.getByRole("list"))]) {
      expect(view.getByText("Inactivo")).toBeInTheDocument();
      expect(view.queryByRole("button", { name: "Cambiar contraseña de Luis García López" })).toBeNull();
      expect(view.queryByRole("button", { name: "Reactivar la cuenta de Ana García López" })).toBeNull();
      expect(view.queryByRole("button", { name: "Cerrar la cuenta de Luis García López" })).toBeNull();
    }

    await userEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Cerrar la cuenta de Ana García López" }));
    await userEvent.click(within(screen.getByRole("list")).getByRole("button", { name: "Reactivar la cuenta de Luis García López" }));

    expect(onSetActive.mock.calls).toEqual([
      [ana, false],
      [luis, true],
    ]);
  });

  it("shows an empty state", () => {
    wrap(<ClientList clients={[]} onSetPassword={() => {}} onClearDeletionRequest={() => {}} onSetActive={() => {}} />);

    expect(screen.getByText("Todavía no hay clientes.")).toBeInTheDocument();
  });
});
