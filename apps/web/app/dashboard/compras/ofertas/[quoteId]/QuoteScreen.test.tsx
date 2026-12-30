// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupplierOffer, SupplierQuoteDetail } from "@repo/core/contract";
import messages from "../../../../../messages/es.json";
import QuoteScreen from "./QuoteScreen";

vi.mock("../../../../actions/supplier-quotes", () => ({
  addQuoteFilesAction: vi.fn(),
  cancelOfferAction: vi.fn(),
  cancelQuoteAction: vi.fn(),
  registerOfferAction: vi.fn(),
}));
vi.mock("../../../../actions/purchase-checks", () => ({ recheckDocumentAction: vi.fn(), dismissCheckAction: vi.fn() }));
const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/dashboard/compras/ofertas/q-1" }));
const actions = await import("../../../../actions/supplier-quotes");

const offer: SupplierOffer = {
  id: "o-1",
  quoteId: "q-1",
  projectId: "p-1",
  code: "EST-PRV025-003",
  sequence: 3,
  receivedOn: "2026-11-10",
  status: "received",
  amountCents: 7_600_000,
  notes: null,
  supplierName: "Perfiles Norte S.L.",
  subject: "Estructura LSF",
  subjectCode: "EST",
  kind: "subcontract",
  approvedBy: null,
  approvedAt: null,
  order: null,
  lines: [],
  warnings: 0,
};

const quote: SupplierQuoteDetail = {
  id: "q-1",
  projectId: "p-1",
  projectRef: "VTH-26-001",
  subjectCode: "EST",
  subject: "Estructura LSF",
  kind: "subcontract",
  subcontractorId: "s-1",
  supplierName: "Perfiles Norte S.L.",
  supplierCode: "PRV025",
  requestedOn: "2026-11-02",
  status: "pending",
  incompleteDocs: true,
  pdfs: 1,
  emails: 0,
  createdAt: "2026-11-02T10:00:00.000Z",
  notes: null,
  createdBy: "Laura Pérez",
  files: [],
  offers: [],
  events: [],
  checks: [],
};

const renderScreen = (props: Partial<Parameters<typeof QuoteScreen>[0]> = {}) =>
  render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <QuoteScreen quote={quote} form={null} canRegister today="2026-11-20" {...props} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.mocked(actions.cancelQuoteAction).mockReset().mockResolvedValue({ success: true });
  vi.mocked(actions.cancelOfferAction).mockReset().mockResolvedValue({ success: true });
});

describe("QuoteScreen", () => {
  it("heads the page with the request, its state and the way back to the list on its obra", () => {
    renderScreen();
    const header = screen.getByRole("heading", { level: 1, name: "EST · Estructura LSF" }).closest("header")!;
    expect(within(header).getByText("Solicitud de oferta · VTH-26-001")).toBeInTheDocument();
    expect(within(header).getByText("Solicitada")).toBeInTheDocument();
    expect(within(header).getByText("Guardada con documentación incompleta.")).toBeInTheDocument();
    expect(within(header).getByRole("link", { name: /Volver a/ })).toHaveAttribute("href", "/dashboard/compras?obra=p-1");
  });

  it("cancels the request from the header once confirmed", async () => {
    renderScreen();
    const header = screen.getByRole("heading", { level: 1 }).closest("header")!;
    await userEvent.click(within(header).getByRole("button", { name: "Cancelar solicitud" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Cancelar la solicitud?" }));
    expect(dialog.getByRole("button", { name: "Mantener solicitud" })).toBeInTheDocument();
    expect(actions.cancelQuoteAction).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar solicitud" }));
    expect(actions.cancelQuoteAction).toHaveBeenCalledWith("q-1");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("cancels an offer; a request with a live one can't be cancelled, nor by who only reads", async () => {
    const { unmount } = renderScreen({ quote: { ...quote, status: "offer_received", offers: [offer] } });
    expect(screen.queryByRole("button", { name: "Cancelar solicitud" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar oferta" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Cancelar la oferta EST-PRV025-003?" }));
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar oferta" }));
    expect(actions.cancelOfferAction).toHaveBeenCalledWith("o-1");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    unmount();

    renderScreen({ canRegister: false });
    expect(screen.queryByRole("button", { name: "Cancelar solicitud" })).not.toBeInTheDocument();
  });
});
