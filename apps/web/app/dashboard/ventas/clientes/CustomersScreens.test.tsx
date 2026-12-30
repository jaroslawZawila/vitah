// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomerDetail, CustomerListItem } from "@repo/core/contract";
import messages from "../../../../messages/es.json";
import CustomersScreen from "./CustomersScreen";
import CustomerFormScreen from "./CustomerFormScreen";
import CustomerScreen from "./[id]/CustomerScreen";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/dashboard/ventas/clientes",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../../actions/customers", () => ({
  createCustomerAction: vi.fn(),
  updateCustomerAction: vi.fn(),
  addCustomerFileAction: vi.fn(),
  createAppAccountAction: vi.fn(),
}));
vi.mock("../../../actions/clients", () => ({
  setClientPasswordAction: vi.fn(),
  clearDeletionRequestAction: vi.fn(),
  setClientActiveAction: vi.fn(),
}));
const actions = await import("../../../actions/customers");
const clientActions = await import("../../../actions/clients");

const ana: CustomerListItem = {
  id: "c-1",
  number: 1,
  code: "CLI001",
  firstName: "Ana",
  surnames: "García López",
  taxId: "12345678Z",
  email: "ana@example.com",
  phone: "+34 600 123 456",
  city: "Santander",
  projects: [{ id: "p-1", ref: "VTH-26-001" }],
  app: "active",
};

const detail: CustomerDetail = {
  ...ana,
  address: "Calle del Sol 5",
  postalCode: "39001",
  province: "Cantabria",
  createdAt: "2026-12-01T10:00:00.000Z",
  appAccount: {
    userId: "u-1",
    email: "ana.app@example.com",
    active: true,
    deletionRequestedAt: "2026-12-10T10:00:00.000Z",
  },
  files: [
    {
      id: "f-1",
      filename: "dni.pdf",
      sizeBytes: 10,
      uploadedBy: "Laura",
      createdAt: "2026-12-02T10:00:00.000Z",
    },
  ],
  events: [
    {
      id: "e-2",
      at: "2026-12-03T10:00:00.000Z",
      userName: "Laura",
      action: "updated",
      detail: { changes: { city: { from: null, to: "Santander" } } },
    },
    {
      id: "e-1",
      at: "2026-12-01T10:00:00.000Z",
      userName: "Laura",
      action: "created",
      detail: {},
    },
  ],
  canEdit: true,
  canManageApp: true,
};

const wrap = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider
      locale="es"
      messages={messages}
      timeZone="Europe/Madrid"
    >
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of [...Object.values(actions), ...Object.values(clientActions)])
    (fn as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
});

describe("Ventas › Clientes", () => {
  it("lists the customers, each opening its record, and searches on the server", async () => {
    wrap(<CustomersScreen customers={[ana]} q="" canCreate />);
    expect(
      screen.getByRole("link", { name: "Nuevo cliente" }),
    ).toHaveAttribute("href", "/dashboard/ventas/clientes/nuevo");
    const table = within(screen.getByRole("table"));
    expect(
      table.getByRole("link", { name: "Ana García López" }),
    ).toHaveAttribute("href", "/dashboard/ventas/clientes/c-1");
    expect(table.getByText("CLI001")).toBeInTheDocument();
    expect(table.getByText("App activa")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "garc");
    await vi.waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        "/dashboard/ventas/clientes?q=garc",
        { scroll: false },
      ),
    );
  });

  it("says so when nothing matches, and offers no new one to a viewer", () => {
    wrap(<CustomersScreen customers={[]} q="nadie" canCreate={false} />);
    expect(
      screen.getByText("Ningún cliente coincide con la búsqueda."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Nuevo cliente" }),
    ).not.toBeInTheDocument();
  });

  it("creates a customer and opens it; shows why it was refused", async () => {
    vi.mocked(actions.createCustomerAction)
      .mockResolvedValueOnce({ error: "invalid_tax_id" })
      .mockResolvedValueOnce({ success: true, id: "c-9" });
    wrap(<CustomerFormScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "Nuevo cliente" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/dashboard/ventas/clientes");
    await userEvent.type(
      screen.getByLabelText("Nombre (o razón social)"),
      "Luis",
    );
    await userEvent.type(screen.getByLabelText("NIF / NIE / CIF"), "123");
    await userEvent.click(
      screen.getByRole("button", { name: "Crear cliente" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "El NIF, NIE o CIF no es válido.",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Crear cliente" }),
    );
    await vi.waitFor(() =>
      expect(router.push).toHaveBeenCalledWith(
        "/dashboard/ventas/clientes/c-9",
      ),
    );
    expect(actions.createCustomerAction).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: "Luis", taxId: "123", city: "", idempotencyKey: expect.any(String) }),
    );
    // The refused form sent again as it was keeps its key: one create.
    const [first, second] = vi.mocked(actions.createCustomerAction).mock.calls.map(([input]) => input.idempotencyKey);
    expect(second).toBe(first);
  });

  it("edits a customer with its record filled in", async () => {
    wrap(<CustomerFormScreen customer={detail} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Editar cliente" }),
    ).toBeInTheDocument();
    expect(screen.getByText("CLI001")).toBeInTheDocument();
    expect(screen.getByLabelText("Población")).toHaveValue("Santander");
    // Both ways out lead to the record, saving nothing.
    expect(screen.getByRole("link", { name: "← Volver al cliente" })).toHaveAttribute("href", "/dashboard/ventas/clientes/c-1");
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/dashboard/ventas/clientes/c-1");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await vi.waitFor(() =>
      expect(actions.updateCustomerAction).toHaveBeenCalledWith(
        "c-1",
        expect.objectContaining({ firstName: "Ana" }),
      ),
    );
    expect(router.push).toHaveBeenCalledWith("/dashboard/ventas/clientes/c-1");
  });
});

describe("a customer's record", () => {
  it("shows its data, homes, documents, app account and history", () => {
    wrap(<CustomerScreen customer={detail} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Ana García López" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Editar datos" })).toHaveAttribute(
      "href",
      "/dashboard/ventas/clientes/c-1/editar",
    );
    expect(screen.getByRole("link", { name: "VTH-26-001" })).toHaveAttribute(
      "href",
      "/dashboard/projects/p-1",
    );
    expect(screen.getByRole("link", { name: "dni.pdf" })).toHaveAttribute(
      "href",
      "/api/v1/customers/c-1/files/f-1",
    );
    const app = within(screen.getByRole("region", { name: "App del cliente" }));
    expect(app.getByText("ana.app@example.com")).toBeInTheDocument();
    expect(app.getByText("Baja solicitada · 10 dic 2026")).toBeInTheDocument();
    const history = within(screen.getByRole("region", { name: "Historial" }));
    expect(history.getByText("Población: — → Santander")).toBeInTheDocument();
  });

  it("uploads a PDF, changes the app password and closes the account once confirmed", async () => {
    wrap(<CustomerScreen customer={detail} />);
    await userEvent.upload(
      screen.getByLabelText("Adjuntar un PDF con sus datos"),
      new File(["%PDF-"], "reserva.pdf", { type: "application/pdf" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Adjuntar" }));
    await vi.waitFor(() =>
      expect(actions.addCustomerFileAction).toHaveBeenCalled(),
    );
    expect(
      (
        vi.mocked(actions.addCustomerFileAction).mock.calls[0]![1] as FormData
      ).get("file"),
    ).toMatchObject({ name: "reserva.pdf" });

    const app = within(screen.getByRole("region", { name: "App del cliente" }));
    await userEvent.click(
      app.getByRole("button", { name: "Cambiar contraseña" }),
    );
    fireEvent.change(app.getByLabelText("Nueva contraseña"), {
      target: { value: "Otra-clave-1" },
    });
    // Once the upload's action has finished.
    await vi.waitFor(() =>
      expect(
        app.getByRole("button", { name: "Guardar contraseña" }),
      ).toBeEnabled(),
    );
    await userEvent.click(
      app.getByRole("button", { name: "Guardar contraseña" }),
    );
    await vi.waitFor(() =>
      expect(clientActions.setClientPasswordAction).toHaveBeenCalled(),
    );

    await userEvent.click(app.getByRole("button", { name: "Cerrar cuenta" }));
    const dialog = within(
      await screen.findByRole("alertdialog", {
        name: "¿Cerrar la cuenta de la app de Ana García López?",
      }),
    );
    await userEvent.click(
      dialog.getByRole("button", { name: "Cerrar cuenta" }),
    );
    expect(clientActions.setClientActiveAction).toHaveBeenCalledWith(
      "u-1",
      false,
    );
  });

  it("sets up an app account for a customer without one (admins)", async () => {
    wrap(
      <CustomerScreen
        customer={{ ...detail, app: "none", appAccount: null }}
      />,
    );
    const app = within(screen.getByRole("region", { name: "App del cliente" }));
    expect(app.getByLabelText("Email para entrar en la app")).toHaveValue(
      "ana@example.com",
    );
    fireEvent.change(app.getByLabelText("Contraseña de la app"), {
      target: { value: "S3cret-pass" },
    });
    await userEvent.click(
      app.getByRole("button", { name: "Crear cuenta de la app" }),
    );
    expect(actions.createAppAccountAction).toHaveBeenCalledWith("c-1", {
      email: "ana@example.com",
      password: "S3cret-pass",
    });
  });

  it("is read only for a viewer", () => {
    wrap(
      <CustomerScreen
        customer={{ ...detail, canEdit: false, canManageApp: false }}
      />,
    );
    expect(
      screen.queryByRole("link", { name: "Editar datos" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Adjuntar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cerrar cuenta" }),
    ).not.toBeInTheDocument();
  });
});
