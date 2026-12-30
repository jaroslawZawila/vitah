// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RemittableInvoice } from "@repo/core/contract";
import messages from "../../../../../messages/es.json";
import NewRemittanceScreen from "./NewRemittanceScreen";

vi.mock("../../../../actions/remittances", () => ({ createRemittanceAction: vi.fn() }));
const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/dashboard/gerencia/remesas/nueva" }));
const actions = await import("../../../../actions/remittances");

const invoice = (overrides: Partial<RemittableInvoice> = {}): RemittableInvoice => ({
  invoiceId: "inv-1",
  number: "MSN-2026/148",
  supplierName: "Montajes Steel Norte S.L.",
  subcontractorId: "sup-msn",
  projectRef: "VTH-26-001",
  dueOn: "2026-10-22",
  owedCents: 1_350_000,
  approvalStatus: "approved",
  blocked: null,
  account: { id: "acc-1", iban: "ES•• •••• 1332", holder: "Montajes Steel Norte S.L." },
  ...overrides,
});

const renderScreen = () =>
  render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <NewRemittanceScreen
        form={{ today: "2026-10-19", invoices: [invoice(), invoice({ invoiceId: "inv-2", number: "SOC-9", blocked: "no_account", account: null })] }}
      />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.mocked(actions.createRemittanceAction).mockReset().mockResolvedValue({ success: true, remittanceId: "rem-7" });
  router.push.mockReset();
});

describe("NewRemittanceScreen", () => {
  it("is titled as its menu says, with a way back and a Cancelar to the list", () => {
    renderScreen();
    expect(screen.getByRole("heading", { level: 1, name: "Nueva remesa" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Volver a/ })).toHaveAttribute("href", "/dashboard/gerencia/remesas");
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/dashboard/gerencia/remesas");
    expect(screen.getByRole("button", { name: "Generar remesa" })).toBeDisabled();
  });

  it("generates it with the invoices ticked and opens it; one that can't go in says why", async () => {
    renderScreen();
    expect(screen.getByText("Sin cuenta bancaria")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /SOC-9/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: /MSN-2026\/148/ }));
    await userEvent.type(screen.getByLabelText("Ordenante (empresa)"), "Constructora S.L.");
    await userEvent.type(screen.getByLabelText("Cuenta de cargo (IBAN)"), "ES9121000418450200051332");
    await userEvent.click(screen.getByRole("button", { name: "Generar remesa" }));
    expect(actions.createRemittanceAction).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceIds: ["inv-1"], requestedOn: "2026-10-19", debtorName: "Constructora S.L." }),
    );
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/dashboard/gerencia/remesas/rem-7"));
  });
});
