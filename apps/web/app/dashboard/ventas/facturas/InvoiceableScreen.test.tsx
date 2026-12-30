// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  InvoiceableHito,
  WithdrawnInvoiceRequest,
} from "@repo/core/contract";
import messages from "../../../../messages/es.json";
import { obra } from "../../../../test/obra-fixture";
import InvoiceableScreen from "./InvoiceableScreen";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/dashboard/ventas/facturas",
}));
vi.mock("../../../actions/sales", () => ({
  markWithdrawalSeenAction: vi.fn(),
}));
const { markWithdrawalSeenAction } = await import("../../../actions/sales");

const hito: InvoiceableHito = {
  requestId: "r-1",
  hitoId: "h-4",
  projectId: "p-1",
  projectRef: "VTH-26-001",
  address: "Calle Mayor 1",
  code: "H4",
  name: "Envolvente estanca",
  amountCents: 5_826_665,
  clientName: "Ana García",
  source: "manual",
  requestedBy: "Rubén García",
  reachedAt: "2026-12-10T10:00:00.000Z",
};
const withdrawn: WithdrawnInvoiceRequest = {
  ...hito,
  requestId: "r-0",
  withdrawnAt: "2026-12-12T10:00:00.000Z",
  withdrawnBy: "Rubén García",
};
const options = [
  {
    id: "p-1",
    ref: "VTH-26-001",
    address: "Calle Mayor 1",
  },
];

function renderScreen(
  props: Partial<Parameters<typeof InvoiceableScreen>[0]> = {},
) {
  return render(
    <NextIntlClientProvider
      locale="es"
      messages={messages}
      timeZone="Europe/Madrid"
    >
      <InvoiceableScreen
        hitos={[hito]}
        withdrawn={[withdrawn]}
        canMarkSeen
        canBill
        options={options}
        obra={null}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() =>
  vi
    .mocked(markWithdrawalSeenAction)
    .mockReset()
    .mockResolvedValue({ success: true }),
);

describe("Ventas › Facturas y cobros", () => {
  it("lists the hitos to invoice, who marked each and when", () => {
    renderScreen();
    const table = within(screen.getByRole("table"));
    expect(
      table.getByRole("link", { name: "H4 · Envolvente estanca" }),
    ).toHaveAttribute("href", "/dashboard/projects/p-1/payments/h-4");
    expect(table.getByText("10 dic 2026 · Rubén García")).toBeInTheDocument();
    expect(screen.getByText("1 hito por facturar")).toBeInTheDocument();
  });

  it("opens the hito's page from anywhere on its row or card, and says so", () => {
    renderScreen();
    const link = within(screen.getByRole("table")).getByRole("link");
    expect(link).toHaveClass("after:absolute", "after:inset-0");
    const row = link.closest("tr")!;
    expect(row).toHaveClass("relative");
    expect(within(row).getByText("Tramitar factura")).toBeInTheDocument();
    expect(screen.getAllByText("Tramitar factura")).toHaveLength(2);
  });

  it("offers a viewer the hito, not its invoicing", () => {
    renderScreen({ canBill: false });
    expect(screen.queryByText("Tramitar factura")).not.toBeInTheDocument();
    expect(screen.getAllByText("Ver hito")).toHaveLength(2);
  });

  it("shows the hitos put back to «Pendiente» until Administración marks each seen", async () => {
    renderScreen();
    const corrections = within(
      screen.getByRole("region", { name: "1 hito devuelto a «Pendiente»" }),
    );
    expect(
      corrections.getByText("Devuelto el 12 dic 2026 · Rubén García"),
    ).toBeInTheDocument();
    await userEvent.click(corrections.getByRole("button", { name: "Visto" }));
    expect(markWithdrawalSeenAction).toHaveBeenCalledWith("r-0");
  });

  it("offers no «Visto» to a viewer", () => {
    renderScreen({ canMarkSeen: false });
    expect(
      screen.queryByRole("button", { name: "Visto" }),
    ).not.toBeInTheDocument();
  });

  it("shows one obra's hitos and payments when one is picked", () => {
    renderScreen({ obra: { id: "p-1", data: obra } });
    expect(screen.queryByText("1 hito por facturar")).not.toBeInTheDocument();
    const table = within(screen.getByRole("table", { name: "Ventas" }));
    expect(
      table.getByRole("link", { name: "Envolvente estanca" }),
    ).toHaveAttribute("href", "/dashboard/projects/p-1/payments/hito-h4");
    // What the invoice and the bank say: with VAT.
    expect(table.getByText("Cobrado · IVA incl.")).toBeInTheDocument();
    expect(table.getByText("73.953,83 €")).toBeInTheDocument();
    // Read only here: the técnico marks it on the project's tab.
    expect(table.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "Abrir la pestaña Ventas de la obra →",
      }),
    ).toHaveAttribute("href", "/dashboard/projects/p-1/payments");
  });

  it("picks an obra in the list's card, and every obra again", async () => {
    const { unmount } = renderScreen();
    const filter = screen.getByRole("combobox", { name: "Obra" });
    expect(filter).toHaveDisplayValue("Todas");
    await userEvent.selectOptions(filter, "p-1");
    expect(router.push).toHaveBeenLastCalledWith("/dashboard/ventas/facturas?obra=p-1");
    unmount();

    renderScreen({ obra: { id: "p-1", data: obra } });
    const picked = screen.getByRole("combobox", { name: "Obra" });
    expect(picked).toHaveDisplayValue("VTH-26-001 Calle Mayor 1");
    await userEvent.selectOptions(picked, "");
    expect(router.push).toHaveBeenLastCalledWith("/dashboard/ventas/facturas");
  });
});
