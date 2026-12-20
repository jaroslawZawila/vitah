// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/es.json";
import CustomerCard from "./CustomerCard";

vi.mock("../../../../actions/customers", () => ({
  setProjectCustomerAction: vi.fn(),
}));
const { setProjectCustomerAction } =
  await import("../../../../actions/customers");

const options = [
  { id: "c-1", code: "CLI001", name: "Ana García", hasApp: true },
  { id: "c-2", code: "CLI002", name: "Luis Pérez", hasApp: false },
];

function renderCard(props: Partial<Parameters<typeof CustomerCard>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <CustomerCard
        projectId="p-1"
        customerId={null}
        appClient={null}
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

describe("CustomerCard", () => {
  it("picks the project's customer", async () => {
    renderCard();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Cliente" }),
      "c-2",
    );
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(setProjectCustomerAction).toHaveBeenCalledWith("p-1", "c-2");
    expect(screen.getByRole("link", { name: "Nuevo cliente" })).toHaveAttribute(
      "href",
      "/dashboard/ventas/clientes/nuevo",
    );
  });

  it("shows the customer and whether they see it in the app, and removes them once confirmed", async () => {
    renderCard({
      customerId: "c-1",
      appClient: { name: "Ana", email: "ana@example.com" },
    });
    expect(screen.getByRole("link", { name: "Ana García" })).toHaveAttribute(
      "href",
      "/dashboard/ventas/clientes/c-1",
    );
    expect(screen.getByText("Ve la vivienda en la app")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Quitar" }));
    const dialog = within(
      await screen.findByRole("alertdialog", {
        name: "¿Quitar a Ana García de este proyecto?",
      }),
    );
    await userEvent.click(dialog.getByRole("button", { name: "Quitar" }));
    expect(setProjectCustomerAction).toHaveBeenCalledWith("p-1", null);
  });

  it("is read only for those who don't keep customers", () => {
    renderCard({ customerId: "c-2", canEdit: false });
    expect(screen.getByText("Sin cuenta de la app.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
