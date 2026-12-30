// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/es.json";
import CustomerTile from "./CustomerTile";

vi.mock("../../../../actions/customers", () => ({
  setProjectCustomerAction: vi.fn(),
}));
const { setProjectCustomerAction } =
  await import("../../../../actions/customers");

const options = [
  { id: "c-1", code: "CLI001", name: "Ana García", hasApp: true },
  { id: "c-2", code: "CLI002", name: "Luis Pérez", hasApp: false },
];

function renderTile(props: Partial<Parameters<typeof CustomerTile>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <CustomerTile
        projectId="p-1"
        customerId={null}
        inApp={false}
        options={options}
        canEdit
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() =>
  vi
    .mocked(setProjectCustomerAction)
    .mockReset()
    .mockResolvedValue({ success: true }),
);

const panel = async (opener: string) => {
  await userEvent.click(screen.getByRole("button", { name: opener }));
  return within(screen.getByRole("dialog", { name: opener }));
};

describe("CustomerTile", () => {
  it("picks the project's customer", async () => {
    renderTile();
    const form = await panel("Elegir cliente");
    await userEvent.selectOptions(form.getByRole("combobox", { name: "Cliente" }), "c-2");
    expect(form.getByRole("link", { name: "Nuevo cliente" })).toHaveAttribute("href", "/dashboard/ventas/clientes/nuevo");
    expect(form.queryByRole("button", { name: "Quitar" })).not.toBeInTheDocument();
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));
    expect(setProjectCustomerAction).toHaveBeenCalledWith("p-1", "c-2");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows the customer and whether they see it in the app, and removes them once confirmed", async () => {
    renderTile({ customerId: "c-1", inApp: true });
    expect(screen.getByRole("link", { name: "Ana García" })).toHaveAttribute("href", "/dashboard/ventas/clientes/c-1");
    expect(screen.getByText("En la app")).toBeInTheDocument();
    await userEvent.click((await panel("Cambiar el cliente")).getByRole("button", { name: "Quitar" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Quitar a Ana García de este proyecto?" }));
    expect(setProjectCustomerAction).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Quitar" }));
    expect(setProjectCustomerAction).toHaveBeenCalledWith("p-1", null);
  });

  it("keeps the panel open with the reason when it is refused", async () => {
    vi.mocked(setProjectCustomerAction).mockResolvedValue({ error: "forbidden" });
    renderTile({ customerId: "c-1" });
    const form = await panel("Cambiar el cliente");
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));
    expect(await form.findByRole("alert")).toHaveTextContent(messages.customers.errors.forbidden);
  });

  it("can't be closed while it saves, so a refusal is always seen", async () => {
    let answer!: (state: { error: "forbidden" }) => void;
    vi.mocked(setProjectCustomerAction).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderTile({ customerId: "c-1" });
    const form = await panel("Cambiar el cliente");
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));
    expect(form.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(document.body);
    answer({ error: "forbidden" });
    expect(await form.findByRole("alert")).toBeInTheDocument();
  });

  it("closes without changing anything, giving the focus back to the pencil", async () => {
    renderTile({ customerId: "c-1" });
    expect(screen.getByText("Cuenta de la app cerrada")).toBeInTheDocument();
    const form = await panel("Cambiar el cliente");
    expect(form.getByRole("combobox")).toHaveFocus();
    await userEvent.click(form.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cambiar el cliente" })).toHaveFocus();
    expect(setProjectCustomerAction).not.toHaveBeenCalled();
  });

  it("offers to create the first customer", async () => {
    renderTile({ options: [] });
    const form = await panel("Elegir cliente");
    expect(form.getByText("Todavía no hay clientes.")).toBeInTheDocument();
    expect(form.getByRole("link", { name: "Nuevo cliente" })).toBeInTheDocument();
    expect(form.queryByRole("button", { name: "Guardar" })).not.toBeInTheDocument();
  });

  it("is read only for those who don't keep customers", () => {
    const { unmount } = renderTile({ customerId: "c-2", canEdit: false });
    expect(screen.getByText("Sin cuenta de la app")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    unmount();
    renderTile({ canEdit: false });
    expect(screen.getByText("Sin cliente")).toBeInTheDocument();
  });
});
