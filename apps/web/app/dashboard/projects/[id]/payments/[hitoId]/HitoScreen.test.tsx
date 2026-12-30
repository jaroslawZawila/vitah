// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { HitoEvent, HitoPayment } from "@repo/core/contract";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../messages/es.json";
import { hito, hitos } from "../../../../../../test/obra-fixture";
import HitoScreen from "./HitoScreen";

vi.mock("../../../../../actions/obra", () => ({
  updateHitoAction: vi.fn(),
  uploadHitoFileAction: vi.fn(),
  removeHitoFileAction: vi.fn(),
  addHitoPaymentAction: vi.fn(),
  cancelHitoPaymentAction: vi.fn(),
  setHitoSalesStateAction: vi.fn(),
}));
const actions = await import("../../../../../actions/obra");

const h3 = hitos.find((h) => h.code === "H3")!;

function renderScreen(props: Partial<Parameters<typeof HitoScreen>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <HitoScreen projectId="p-1" hito={hito()} payments={[]} events={[]} today="2026-10-20" canManage {...props} />
    </NextIntlClientProvider>,
  );
}

/** The collection form unfolds from its button. */
const openCollection = () => userEvent.click(screen.getByRole("button", { name: "Registrar cobro" }));

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(actions)) (fn as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
});

describe("HitoScreen", () => {
  it("shows the hito's pipeline, invoice and amounts: with VAT only where its payments are recorded", async () => {
    renderScreen({ hito: h3 });

    expect(screen.getByRole("heading", { name: "Estructura Steel Frame" })).toBeInTheDocument();
    expect(screen.getByText("Hito H3 · 15 %")).toBeInTheDocument();
    const steps = within(screen.getByRole("list", { name: "Estado del hito" }));
    expect(steps.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Pendiente",
      "Hito alcanzado y facturar",
      "Factura emitida24 sept 2026",
      "CobradoVence el 1 oct 2026",
    ]);
    expect(steps.getByText("Factura emitida").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText(/^Se factura: .* · 67\.230,75 €$/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Factura H3/ })).toHaveAttribute("href", "/api/v1/projects/p-1/hitos/hito-h3/files/invoice");
    expect(screen.getByText(/Vence el 1 oct 2026: 5 días hábiles desde la factura/)).toBeInTheDocument();
    await openCollection();
    expect(screen.getByLabelText("Importe cobrado (€, IVA incluido)")).toHaveValue("73.953,83");
  });

  it("shows no conditions for the acta, no acta and no notes on the app or the contract", () => {
    renderScreen({ hito: h3 });
    for (const gone of ["Condiciones para el acta", "Acta fotográfica de conformidad", "En la app del cliente", "Contrato"]) {
      expect(screen.queryByText(gone)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Acta/ })).not.toBeInTheDocument();
  });

  it("uploads the invoice with its number and date", async () => {
    renderScreen();

    await userEvent.click(screen.getByRole("button", { name: "Subir factura" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Subir factura" }));
    await userEvent.upload(dialog.getByLabelText("Archivo PDF"), new File(["%PDF-"], "factura.pdf", { type: "application/pdf" }));
    fireEvent.change(dialog.getByLabelText("Fecha de la factura"), { target: { value: "2026-10-20" } });
    fireEvent.submit(dialog.getByRole("button", { name: "Subir" }).closest("form")!);

    await vi.waitFor(() => expect(actions.uploadHitoFileAction).toHaveBeenCalled());
    const [projectId, hitoId, kind, , form] = vi.mocked(actions.uploadHitoFileAction).mock.calls[0]!;
    expect([projectId, hitoId, kind]).toEqual(["p-1", "hito-h4", "invoice"]);
    expect((form as FormData).get("date")).toBe("2026-10-20");
  });

  it("records a payment with its proof, and cancels one only once confirmed", async () => {
    const { unmount } = renderScreen({ hito: h3 });

    await openCollection();
    fireEvent.change(screen.getByLabelText("Fecha de cobro"), { target: { value: "2026-09-30" } });
    fireEvent.change(screen.getByLabelText("Importe cobrado (€, IVA incluido)"), { target: { value: "1.000,50" } });
    await userEvent.type(screen.getByLabelText("Nota (opcional)"), "Transferencia");
    await userEvent.upload(screen.getByLabelText("Justificante (opcional)"), new File(["%PDF-"], "t.pdf", { type: "application/pdf" }));
    await userEvent.click(screen.getByRole("button", { name: "Registrar cobro" }));
    await vi.waitFor(() => expect(actions.addHitoPaymentAction).toHaveBeenCalled());
    const [projectId, hitoId, form] = vi.mocked(actions.addHitoPaymentAction).mock.calls[0]!;
    expect([projectId, hitoId]).toEqual(["p-1", "hito-h3"]);
    expect(JSON.parse(String((form as FormData).get("data")))).toEqual({
      paidOn: "2026-09-30",
      amountCents: 100_050,
      note: "Transferencia",
      // The form's idempotency key: sent twice, the payment is recorded once.
      idempotencyKey: expect.any(String),
    });
    expect((form as FormData).get("file")).toMatchObject({ name: "t.pdf" });
    // Recorded: the form folds away.
    await waitFor(() => expect(screen.queryByLabelText("Fecha de cobro")).not.toBeInTheDocument());
    unmount();

    const payment: HitoPayment = {
      id: "pay-1",
      paidOn: "2026-09-30",
      amountCents: 3_000_000,
      note: null,
      proof: { filename: "t.pdf", sizeBytes: 5 },
      createdBy: "Laura",
      createdAt: "2026-09-30T10:00:00Z",
      cancelledAt: null,
      cancelledBy: null,
    };
    renderScreen({ hito: { ...h3, collectedCents: 3_000_000, balanceCents: h3.totalCents - 3_000_000 }, payments: [payment] });
    expect(screen.getByRole("link", { name: "Justificante" })).toHaveAttribute("href", "/api/v1/projects/p-1/hitos/hito-h3/payments/pay-1/proof");
    await userEvent.click(screen.getByRole("button", { name: "Anular cobro" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Anular el cobro del H3?" }));
    expect(dialog.getByText(/Se anula el cobro de 30\.000,00 € del 30 sept 2026.*queda en el historial del hito\./)).toBeInTheDocument();
    expect(actions.cancelHitoPaymentAction).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Anular cobro" }));
    expect(actions.cancelHitoPaymentAction).toHaveBeenCalledWith("p-1", "hito-h3", "pay-1");
  });

  it("lets the técnico mark the hito to invoice", async () => {
    renderScreen();
    const sales = within(screen.getByRole("region", { name: "En Ventas" }));
    await userEvent.selectOptions(sales.getByRole("combobox", { name: "Estado de H4 en Ventas" }), "requested");
    expect(actions.setHitoSalesStateAction).toHaveBeenCalledWith("p-1", "hito-h4", { state: "requested" });
  });

  it("shows the hito's Ventas state without the selector once invoiced, or to a viewer", () => {
    renderScreen({ hito: h3 });
    const sales = within(screen.getByRole("region", { name: "En Ventas" }));
    expect(sales.queryByRole("combobox")).not.toBeInTheDocument();
    expect(sales.getByText("Factura emitida")).toBeInTheDocument();

    renderScreen({ canManage: false, canBill: false });
    const readOnly = within(screen.getAllByRole("region", { name: "En Ventas" })[1]!);
    expect(readOnly.queryByRole("combobox")).not.toBeInTheDocument();
    expect(readOnly.getByText("El técnico lo marca cuando se puede facturar.")).toBeInTheDocument();
  });

  it("takes the invoice off only once confirmed", async () => {
    renderScreen({ hito: h3 });

    await userEvent.click(screen.getByRole("button", { name: "Quitar" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Quitar la factura del H3?" }));
    expect(dialog.getByText(/El PDF se conserva y la retirada queda en el historial del hito\./)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(actions.removeHitoFileAction).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Quitar" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Quitar factura" }));
    expect(actions.removeHitoFileAction).toHaveBeenCalledWith("p-1", "hito-h3", "invoice");
  });

  it("folds the collection form away on Cancelar, recording nothing", async () => {
    renderScreen({ hito: h3 });
    expect(screen.queryByLabelText("Fecha de cobro")).not.toBeInTheDocument();
    await openCollection();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Fecha de cobro")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar cobro" })).toBeInTheDocument();
    expect(actions.addHitoPaymentAction).not.toHaveBeenCalled();
  });

  it("keeps a voided collection in the list, struck out, with who voided it", () => {
    const voided: HitoPayment = {
      id: "pay-1",
      paidOn: "2026-09-30",
      amountCents: 3_000_000,
      note: null,
      proof: null,
      createdBy: "Laura",
      createdAt: "2026-09-30T10:00:00Z",
      cancelledAt: "2026-10-01T10:00:00Z",
      cancelledBy: "Ana",
    };
    renderScreen({ hito: h3, payments: [voided] });
    const row = within(screen.getByRole("list", { name: "Cobros" })).getByRole("listitem");
    expect(within(row).getByText("30.000,00 €").parentElement).toHaveClass("line-through");
    expect(within(row).getByText("Anulado · Ana")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Anular cobro" })).not.toBeInTheDocument();
  });

  it("takes no payment dated after today", async () => {
    renderScreen({ hito: h3 });
    await openCollection();
    expect(screen.getByLabelText("Fecha de cobro")).toHaveAttribute("max", "2026-10-20");
  });

  it("shows the history: what was registered, corrected and cancelled, when and by whom, with every PDF", () => {
    // Newest first, as core gives them.
    const events: HitoEvent[] = [
      { id: "e-7", at: "2026-10-05T08:15:00.000Z", userName: null, action: "invoice_removed", detail: { date: "2026-09-24", sizeBytes: 2 * 1024 * 1024 } },
      { id: "e-6", at: "2026-10-03T09:00:00.000Z", userName: "Ana Admin", action: "payment_cancelled", detail: { paidOn: "2026-10-01", amountCents: 7_000_000 } },
      { id: "e-5", at: "2026-10-02T16:40:00.000Z", userName: "Ana Admin", action: "payment_registered", detail: { paidOn: "2026-10-01", amountCents: 7_000_000, previous: { paidOn: "2026-09-30", amountCents: 7_395_383 } } },
      { id: "e-4", at: "2026-09-30T10:05:00.000Z", userName: "Laura Gestora", action: "payment_registered", detail: { paidOn: "2026-09-30", amountCents: 7_395_383, previous: null } },
      { id: "e-4b", at: "2026-09-29T10:00:00.000Z", userName: "Laura Gestora", action: "invoice_request_withdrawn", detail: { source: "manual" } },
      { id: "e-4a", at: "2026-09-28T10:00:00.000Z", userName: "Laura Gestora", action: "invoice_requested", detail: { source: "manual" } },
      { id: "e-3", at: "2026-09-25T10:00:00.000Z", userName: "Laura Gestora", action: "invoice_uploaded", detail: { date: "2026-09-24", sizeBytes: 2 * 1024 * 1024, previous: null }, current: false },
      { id: "e-2", at: "2026-09-24T22:30:00.000Z", userName: "Laura Gestora", action: "acta_uploaded", detail: { date: "2026-09-24", sizeBytes: 350 * 1024, previous: { date: "2026-09-23", sizeBytes: 340 * 1024 } }, current: true },
      { id: "e-1", at: "2026-09-23T12:00:00.000Z", userName: "Laura Gestora", action: "acta_uploaded", detail: { date: "2026-09-23", sizeBytes: 340 * 1024, previous: null }, current: false },
    ];
    renderScreen({ hito: h3, events });

    const rows = within(screen.getByRole("list", { name: "Historial" })).getAllByRole("listitem");
    // Intl puts a no-break space before the € sign.
    expect(rows.map((row) => row.textContent?.replace(/\u00a0/g, " "))).toEqual([
      "5 oct 2026, 10:15Factura quitada: emitida el 24 sept 2026 (2 MB)Descargar PDF",
      "3 oct 2026, 11:00Cobro anulado: 70.000,00 €, cobrado el 1 oct 2026 · Ana Admin",
      "2 oct 2026, 18:40Cobro corregido: 70.000,00 €, cobrado el 1 oct 2026. Antes: 73.953,83 €, cobrado el 30 sept 2026 · Ana Admin",
      "30 sept 2026, 12:05Cobro registrado: 73.953,83 €, cobrado el 30 sept 2026 · Laura Gestora",
      "29 sept 2026, 12:00Devuelto a «Pendiente»: sale de la lista para facturar · Laura Gestora",
      "28 sept 2026, 12:00Marcado «Hito alcanzado y facturar» · Laura Gestora",
      "25 sept 2026, 12:00Factura subida: emitida el 24 sept 2026 (2 MB) · Laura GestoraDescargar PDF",
      // 22:30 UTC is already the 25th in Spain.
      "25 sept 2026, 00:30Acta firmada sustituida: firmada el 24 sept 2026 (350 kB). Antes: firmada el 23 sept 2026 (340 kB) · Laura GestoraDescargar PDFvigenteDescargar el anterior",
      "23 sept 2026, 14:00Acta firmada subida: firmada el 23 sept 2026 (340 kB) · Laura GestoraDescargar PDF",
    ]);
    // Each PDF the history names, current or not, opens from its own entry.
    const files = "/api/v1/projects/p-1/hitos/hito-h3/files";
    expect(within(rows[0]!).getByRole("link", { name: "Descargar PDF" })).toHaveAttribute("href", `${files}/invoice?eventId=e-7`);
    expect(within(rows[7]!).getByRole("link", { name: "Descargar PDF" })).toHaveAttribute("href", `${files}/acta?eventId=e-2`);
    expect(within(rows[4]!).queryByRole("link")).not.toBeInTheDocument();
    expect(within(rows[7]!).getByRole("link", { name: "Descargar el anterior" })).toHaveAttribute(
      "href",
      `${files}/acta?eventId=e-2&previous=1`,
    );
    expect(within(rows[1]!).queryByRole("link")).not.toBeInTheDocument();
  });

  it("says so when nothing has been recorded yet", () => {
    renderScreen();
    expect(within(screen.getByRole("region", { name: "Historial" })).getByText("Todavía no hay nada registrado.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Historial" })).not.toBeInTheDocument();
  });

  it("is read-only for viewers", () => {
    renderScreen({ canManage: false });
    expect(screen.queryByRole("button", { name: "Editar hito" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Subir factura" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar cobro" })).not.toBeInTheDocument();
  });
});
