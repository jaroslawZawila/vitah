// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import english from "../../../../../../messages/en.json";
import messages from "../../../../../../messages/es.json";
import type { PurchaseDocumentCheck } from "@repo/core/contract";
import { orderDetail } from "../../../../../../test/purchasing-fixture";
import { invoiceItem, milestones } from "../../../../../../test/invoice-fixture";
import OrderScreen from "./OrderScreen";

vi.mock("../../../../../actions/purchasing", () => ({
  setPurchaseStatusAction: vi.fn(),
  addOrderDocumentAction: vi.fn(),
  addOrderDocumentVersionAction: vi.fn(),
  deleteOrderDocumentAction: vi.fn(),
}));
vi.mock("../../../../../actions/purchase-invoices", () => ({ setOrderMilestonesAction: vi.fn() }));
vi.mock("../../../../../actions/purchase-checks", () => ({ recheckDocumentAction: vi.fn(), dismissCheckAction: vi.fn() }));
const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
const checkActions = await import("../../../../../actions/purchase-checks");
const actions = await import("../../../../../actions/purchasing");
const invoiceActions = await import("../../../../../actions/purchase-invoices");

function renderScreen(props: Partial<Parameters<typeof OrderScreen>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <OrderScreen projectId="p-1" order={orderDetail} canManage {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(actions.setPurchaseStatusAction).mockReset().mockResolvedValue({ success: true });
  vi.mocked(actions.addOrderDocumentAction).mockReset().mockResolvedValue({ success: true });
  vi.mocked(actions.addOrderDocumentVersionAction).mockReset().mockResolvedValue({ success: true });
  vi.mocked(actions.deleteOrderDocumentAction).mockReset().mockResolvedValue({ success: true });
  vi.mocked(invoiceActions.setOrderMilestonesAction).mockReset().mockResolvedValue({ success: true });
});

describe("OrderScreen", () => {
  it("shows the order: status, supplier, late warning, steps, lines, data and history", () => {
    renderScreen();

    expect(screen.getByRole("heading", { level: 1, name: "Mampostería de piedra natural, 24 m²" })).toBeInTheDocument();
    expect(screen.getByText("PED-049")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Piedra de Liébana" })).toHaveAttribute("href", "/dashboard/subcontratas/empresas/sup-liebana");

    const late = screen.getByRole("status");
    expect(late).toHaveTextContent("Entrega con 3 días de retraso. Estaba prevista el 14 oct 2026. El capítulo 06 sigue en curso.");
    expect(within(late).getByRole("link", { name: "Registrar incidencia" })).toHaveAttribute("href", "/dashboard/projects/p-1/obra/incidencias");

    const steps = within(screen.getByRole("region", { name: "Estado del pedido" }));
    expect(steps.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Pedido en tramitación2 oct 2026",
      "Pedido hecho3 oct 2026",
      "Confirmado",
      "En tránsito13 oct 2026",
      "Entregadoprevisto 14 oct 2026",
    ]);
    expect(steps.getByRole("listitem", { current: "step" })).toHaveTextContent("En tránsito");

    const lines = within(screen.getByRole("region", { name: "Partidas del pedido" }));
    expect(lines.getByText("Coste del presupuesto Rev.1 aceptado, sin margen")).toBeInTheDocument();
    const row = lines.getByText("06.05").closest("tr")!;
    expect(within(row).getByText("3.324,00")).toBeInTheDocument();
    expect(within(row).getByText("400,00")).toBeInTheDocument();
    expect(within(row).getByText("Sí")).toBeInTheDocument();
    expect(within(row).getByText(/\+196,00/)).toHaveClass("text-bad");
    // On a phone the headings are hidden and the row is a card: each figure says what it is.
    for (const label of ["Coste presup.", "Otros pedidos", "Este pedido", "Cierra", "Desviación"]) {
      expect(within(row).getByText(label)).toBeInTheDocument();
    }

    const data = within(screen.getByRole("region", { name: "Datos" }));
    expect(data.getByText("3 oct 2026")).toBeInTheDocument();
    expect(data.getByRole("link", { name: "Cambiar" })).toHaveAttribute("href", "/dashboard/projects/p-1/compras/order-49/editar");
    expect(data.getByText("Laura Pérez · 2 oct 2026")).toBeInTheDocument();

    const history = within(screen.getByRole("region", { name: "Historial" }));
    expect(history.getByText("Confirmado → En tránsito")).toBeInTheDocument();
    expect(history.getByText("Importe de 06.05: 3.050,00 → 3.120,00")).toBeInTheDocument();
    expect(history.getByText(/Portes incluidos/)).toBeInTheDocument();
    expect(history.getByText("Creado con 1 partida, 3.050,00 €")).toBeInTheDocument();
  });

  it("tells in the history when an edit took the payment schedule with it", () => {
    const [, lines] = orderDetail.events;
    const edited = (id: string, scheduleDeltaCents: number) => ({ ...lines!, id, detail: { ...lines!.detail, scheduleDeltaCents } });
    renderScreen({ order: { ...orderDetail, events: [edited("ev-8", -4_000), edited("ev-7", 7_000)] } });
    const history = within(screen.getByRole("region", { name: "Historial" }));
    expect(history.getAllByText("Importe de 06.05: 3.050,00 → 3.120,00")).toHaveLength(2);
    expect(history.getByText(/Calendario de pagos: nuevo hito de 70,00 €/)).toBeInTheDocument();
    expect(history.getByText(/Calendario de pagos: 40,00 € menos en los últimos hitos sin facturar/)).toBeInTheDocument();
    expect(english.purchasing.history).toMatchObject({ scheduleRaised: expect.any(String), scheduleCut: expect.any(String) });
  });

  it("records the delivery with its day and a note", async () => {
    renderScreen();

    await userEvent.click(screen.getByRole("button", { name: "Registrar entrega" }));
    const form = within(screen.getByRole("form", { name: "Registrar entrega" }));
    expect(form.getByLabelText("Fecha de entrega")).toHaveAttribute("max", "2026-10-17");
    await userEvent.clear(form.getByLabelText("Fecha de entrega"));
    await userEvent.type(form.getByLabelText("Fecha de entrega"), "2026-10-16");
    await userEvent.type(form.getByLabelText("Nota (opcional)"), "Albarán 3321");
    await userEvent.click(form.getByRole("button", { name: "Confirmar entrega" }));

    expect(actions.setPurchaseStatusAction).toHaveBeenCalledWith("p-1", "order-49", {
      status: "delivered",
      date: "2026-10-16",
      note: "Albarán 3321",
    });
    // The form closes once the action answers.
    await waitFor(() => expect(screen.queryByRole("form", { name: "Registrar entrega" })).not.toBeInTheDocument());
  });

  it("moves a pending subcontract on at once, and shows the error core returns", async () => {
    vi.mocked(actions.setPurchaseStatusAction).mockResolvedValue({ error: "invalid_state" });
    renderScreen({ order: { ...orderDetail, kind: "subcontract", status: "pending", lateDays: null } });

    await userEvent.click(screen.getByRole("button", { name: "Marcar contratado" }));
    expect(actions.setPurchaseStatusAction).toHaveBeenCalledWith("p-1", "order-49", { status: "contracted" });
    expect(await screen.findByRole("alert")).toHaveTextContent("El pedido ya no está en ese estado. Recarga la página.");
  });

  it("cancels the order once confirmed", async () => {
    renderScreen();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar pedido" }));
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Cancelar el pedido PED-049?" }));
    expect(dialog.getByText(/Deja de sumar a lo contratado y queda solo como historial/)).toBeInTheDocument();
    expect(actions.setPurchaseStatusAction).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar pedido" }));
    expect(actions.setPurchaseStatusAction).toHaveBeenCalledWith("p-1", "order-49", { status: "cancelled" });
    // The buttons come back once the action answers.
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancelar pedido" })).toBeEnabled());
  });

  it("lists the order's documents, each with its versions", () => {
    renderScreen();
    const documents = within(screen.getByRole("region", { name: /Documentos/ }));
    expect(documents.getByText("Pedido PED-049")).toBeInTheDocument();
    expect(documents.getByText("v2 · vigente")).toBeInTheDocument();
    const [current, older] = documents.getAllByRole("link", { name: /Pedido_PED-049\.pdf/ });
    expect(current).toHaveAttribute("href", "/api/v1/purchases/order-49/documents/doc-1");
    expect(older).toHaveAttribute("href", "/api/v1/purchases/order-49/documents/doc-1?versionId=v-1");
    expect(documents.getByText(/«Portes incluidos»/)).toBeInTheDocument();
  });

  it("adds a document named after its file, a new version with its reason, and removes one", async () => {
    renderScreen();
    const documents = within(screen.getByRole("region", { name: /Documentos/ }));
    await userEvent.click(documents.getByRole("button", { name: "Añadir documento" }));
    const contract = new File(["%PDF"], "Contrato firmado.pdf", { type: "application/pdf" });
    await userEvent.upload(documents.getByLabelText("Elegir archivo"), contract);
    expect(documents.getByLabelText("Nombre")).toHaveValue("Contrato firmado");
    await userEvent.click(documents.getByRole("button", { name: "Subir" }));
    const [projectId, orderId, added] = vi.mocked(actions.addOrderDocumentAction).mock.calls[0]!;
    expect([projectId, orderId, added.get("title"), added.get("file")]).toEqual(["p-1", "order-49", "Contrato firmado", contract]);
    // The form closes once the upload is in: only then is the next thing clicked.
    await waitFor(() => expect(documents.queryByRole("form", { name: "Añadir documento" })).not.toBeInTheDocument());
    const remove = documents.getByRole("button", { name: "Eliminar Pedido PED-049" });
    await waitFor(() => expect(remove).toBeEnabled());

    await userEvent.click(documents.getByRole("button", { name: "Nueva versión" }));
    const v3 = new File(["%PDF"], "v3.pdf", { type: "application/pdf" });
    await userEvent.upload(documents.getByLabelText("Elegir archivo"), v3);
    await userEvent.type(documents.getByLabelText("Motivo (opcional)"), "Precio corregido");
    await userEvent.click(documents.getByRole("button", { name: "Subir" }));
    const [, , documentId, version] = vi.mocked(actions.addOrderDocumentVersionAction).mock.calls[0]!;
    expect([documentId, version.get("file"), version.get("note")]).toEqual(["doc-1", v3, "Precio corregido"]);
    await waitFor(() => expect(documents.queryByRole("form", { name: "Nueva versión de Pedido PED-049" })).not.toBeInTheDocument());
    // "Eliminar" is disabled while an upload runs.
    await waitFor(() => expect(remove).toBeEnabled());

    await userEvent.click(remove);
    // It says what happens: it leaves the order, and an admin can restore it.
    const dialog = within(await screen.findByRole("alertdialog", { name: "¿Eliminar el documento «Pedido PED-049» del pedido?" }));
    expect(
      dialog.getByText("Se elimina con todas sus versiones y deja de verse en el pedido. Un administrador puede restaurarlo desde Elementos eliminados."),
    ).toBeInTheDocument();
    expect(actions.deleteOrderDocumentAction).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole("button", { name: "Eliminar documento" }));
    expect(actions.deleteOrderDocumentAction).toHaveBeenCalledWith("p-1", "order-49", "doc-1");
    await waitFor(() => expect(remove).toBeEnabled());
  });

  it("says why a document couldn't be removed", async () => {
    vi.mocked(actions.deleteOrderDocumentAction).mockResolvedValue({ error: "not_found" });
    renderScreen();
    await userEvent.click(screen.getByRole("button", { name: "Eliminar Pedido PED-049" }));
    const dialog = within(await screen.findByRole("alertdialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Eliminar documento" }));
    // In the dialog, which stays open; closing it leaves the card clean.
    expect(await dialog.findByRole("alert")).toHaveTextContent("No se ha encontrado el pedido.");
    // Cancel waits until the action has finished.
    await waitFor(() => expect(dialog.getByRole("button", { name: "Cancelar" })).toBeEnabled());
    await userEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(within(screen.getByRole("region", { name: /Documentos/ })).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("refuses a PDF over 4 MB before sending it", async () => {
    renderScreen();
    await userEvent.click(screen.getByRole("button", { name: "Añadir documento" }));
    const big = new File(["%PDF"], "grande.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 5 * 1024 * 1024 });
    await userEvent.upload(screen.getByLabelText("Elegir archivo"), big);
    expect(screen.getByRole("alert")).toHaveTextContent("El archivo supera el máximo de 4 MB.");
    expect(screen.getByRole("button", { name: "Subir" })).toBeDisabled();
    expect(actions.addOrderDocumentAction).not.toHaveBeenCalled();
  });

  it("offers nothing to change once delivered or cancelled", () => {
    const { unmount } = renderScreen({ order: { ...orderDetail, status: "delivered", lateDays: null, completedOn: "2026-10-16" } });
    expect(screen.queryByRole("button", { name: "Cancelar pedido" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registrar entrega" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Editar" })).toBeInTheDocument();
    unmount();

    renderScreen({ order: { ...orderDetail, status: "cancelled", lateDays: null, reached: { ...orderDetail.reached, cancelled: "2026-10-15" } } });
    expect(screen.queryByRole("link", { name: "Editar" })).not.toBeInTheDocument();
    expect(screen.getByText("Cancelado el 15 oct 2026: no suma a lo contratado.")).toBeInTheDocument();
  });

  it("is read-only for viewers", () => {
    renderScreen({ canManage: false });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Editar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Añadir documento" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Pedido_PED-049\.pdf/ })).toHaveLength(2);
  });

  describe("invoices", () => {
    /** PED-004: the structure, contracted, with its three milestones and invoices. */
    const structure = {
      ...orderDetail,
      id: "order-4",
      number: 4,
      kind: "subcontract" as const,
      status: "contracted" as const,
      lateDays: null,
      amountCents: 8_700_000,
      description: "Estructura Steel Frame",
      terms: { paymentDays: 30, retentionBp: 500, vatKind: "reverse_charge" as const },
      milestones,
      invoices: [invoiceItem()],
      invoicing: { invoicedCents: 5_880_000, paidCents: 4_236_000, outstandingCents: 1_350_000, retainedCents: 294_000, toInvoiceCents: 2_820_000 },
    };

    it("shows the schedule, its invoices, the order's invoicing and its terms; registers an invoice", () => {
      renderScreen({ order: structure });

      // In the header and beside the order's invoices.
      const register = screen.getAllByRole("link", { name: "Registrar factura" });
      expect(register.map((link) => link.getAttribute("href"))).toEqual(Array(2).fill("/dashboard/compras/facturas/nueva?pedido=order-4"));
      const schedule = within(screen.getByRole("region", { name: "Hitos de pago del contrato" }));
      const second = schedule.getByText("Entrega en obra").closest("tr")!;
      expect(within(second).getByText("34,48")).toBeInTheDocument();
      // Its state pill, and the phone's name for the invoice column.
      expect(within(second).getAllByText("Factura")).toHaveLength(2);
      expect(within(second).getByRole("link", { name: "MSN-2026/148" })).toHaveAttribute("href", "/dashboard/compras/facturas/inv-148");
      expect(schedule.getByText("✓ Cuadra con el pedido")).toBeInTheDocument();
      expect(schedule.getByText("28.200,00")).toBeInTheDocument();
      expect(schedule.getByText("Facturación")).toBeInTheDocument();

      const invoices = within(screen.getByRole("region", { name: /Facturas del pedido/ }));
      const row = invoices.getByRole("link", { name: "MSN-2026/148" }).closest("tr")!;
      expect(within(row).getByText("Pago parcial")).toBeInTheDocument();
      // Its amount without VAT; what is paid with VAT is on the invoice's own page (Compras › Facturas).
      expect(invoices.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Factura", "Hito", "Fecha", "Vence", "Importe", "Estado"]);
      expect(within(row).queryByText("28.500,00")).not.toBeInTheDocument();

      const data = within(screen.getByRole("region", { name: "Datos" }));
      expect(data.getByText("30 días desde la factura")).toBeInTheDocument();
      expect(data.getByText("5 % de garantía")).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent("IVA");
      expect(data.queryByText("Inversión del sujeto pasivo")).not.toBeInTheDocument();
    });

    it("edits the schedule: an invoiced milestone stays, the others add up to the order", async () => {
      renderScreen({ order: structure });
      const schedule = within(screen.getByRole("region", { name: "Hitos de pago del contrato" }));
      await userEvent.click(schedule.getByRole("button", { name: "Editar hitos" }));

      expect(schedule.getByRole("textbox", { name: "Importe del hito 1" })).toBeDisabled();
      expect(schedule.queryByRole("button", { name: "Eliminar el hito 1" })).not.toBeInTheDocument();
      const third = schedule.getByRole("textbox", { name: "Importe del hito 3" });
      await userEvent.clear(third);
      await userEvent.type(third, "18000");
      expect(schedule.getByRole("button", { name: "Guardar hitos" })).toBeDisabled();

      await userEvent.click(schedule.getByRole("button", { name: "Añadir hito" }));
      await userEvent.type(schedule.getByRole("textbox", { name: "Concepto del hito 4" }), "Recepción");
      expect(schedule.getByRole("textbox", { name: "Importe del hito 4" })).toHaveValue("9.000,00");
      await userEvent.click(schedule.getByRole("button", { name: "Guardar hitos" }));

      expect(invoiceActions.setOrderMilestonesAction).toHaveBeenCalledWith("order-4", [
        { id: "m-1", concept: "Inicio de fabricación", amountCents: 3_000_000 },
        { id: "m-2", concept: "Entrega en obra", amountCents: 3_000_000 },
        { id: "m-3", concept: "Fin de montaje", amountCents: 1_800_000 },
        { concept: "Recepción", amountCents: 900_000 },
      ]);
      expect(await schedule.findByRole("button", { name: "Editar hitos" })).toBeInTheDocument();
    });

    it("shows a pending order's invoices without a way to register one, and viewers no editing", () => {
      renderScreen({ order: { ...orderDetail, status: "pending", lateDays: null } });
      expect(screen.queryByRole("link", { name: "Registrar factura" })).not.toBeInTheDocument();
      expect(screen.getByText("Sin hitos: las facturas se registran libremente contra el pedido.")).toBeInTheDocument();
      expect(screen.getByText("Todavía no hay facturas de este pedido.")).toBeInTheDocument();
    });
  });
});

describe("OrderScreen from an old purchase request", () => {
  it("names the request it was made from, which has no page any more", () => {
    renderScreen({ order: { ...orderDetail, request: { id: "req-1", number: 1 } } });
    expect(screen.getByText("SOL-001")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "SOL-001" })).not.toBeInTheDocument();
  });
});

describe("OrderScreen with modificados", () => {
  it("shows the original amount, each modificado with its lines and PDF, and how to record another", () => {
    renderScreen({
      order: {
        ...orderDetail,
        originalAmountCents: 300_000,
        amendments: [
          {
            id: "am-1",
            number: 1,
            concept: "Portes incluidos según confirmación",
            signedOn: "2026-10-06",
            amountBeforeCents: 300_000,
            amountAfterCents: 312_000,
            changes: [{ code: "06.05", lineageId: "lin-0605", from: { amountCents: 300_000, closesLine: true }, to: { amountCents: 312_000, closesLine: true } }],
            document: { id: "doc-1", title: "Modificado nº 1" },
            by: "Laura Pérez",
            at: "2026-10-06T10:00:00.000Z",
          },
        ],
      },
    });
    const card = within(screen.getByRole("region", { name: /Modificados/ }));
    expect(card.getByText("3.000,00 €")).toBeInTheDocument();
    expect(card.getByText("(+120,00 €)")).toHaveClass("text-bad");
    const item = within(card.getByRole("listitem"));
    expect(item.getByText("Modificado nº 1", { selector: "b" })).toBeInTheDocument();
    expect(item.getByText("Importe de 06.05: 3.000,00 → 3.120,00")).toBeInTheDocument();
    expect(item.getByRole("link", { name: "Modificado nº 1" })).toHaveAttribute("href", "/api/v1/purchases/order-49/documents/doc-1");
    expect(card.getByRole("link", { name: "Registrar modificado" })).toHaveAttribute("href", "/dashboard/projects/p-1/compras/order-49/modificado");
    renderScreen({
      order: {
        ...orderDetail,
        events: [{ id: "ev-9", action: "amended", detail: { number: 1, concept: "Portes", deltaCents: 12_000 }, note: null, by: "Laura Pérez", at: "2026-10-06T10:00:00.000Z" }],
      },
    });
    expect(screen.getAllByText(/Modificado nº 1: \+120,00 €/).length).toBeGreaterThan(0);
  });

  it("offers no modificado to viewers or on a pending order", () => {
    renderScreen({ canManage: false });
    expect(screen.queryByRole("link", { name: "Registrar modificado" })).not.toBeInTheDocument();
    renderScreen({ order: { ...orderDetail, status: "pending" } });
    expect(screen.queryByRole("link", { name: "Registrar modificado" })).not.toBeInTheDocument();
  });
});

describe("OrderScreen with the AI's review of its documents", () => {
  const check = (overrides: Partial<PurchaseDocumentCheck> = {}): PurchaseDocumentCheck => ({
    id: "chk-1",
    subject: "order_document",
    label: "Pedido PED-049 · v2",
    status: "done",
    findings: [
      { kind: "amount_mismatch", detail: { es: "El PDF dice 3.300 €; el pedido, 3.120 €.", en: "The PDF says €3,300; the order, €3,120." } },
      { kind: "duplicate", detail: null, duplicate: { label: "Pedido PED-049 · v1", orderId: "order-49", projectId: "p-1", invoiceId: null } },
    ],
    reason: null,
    checkedAt: "2026-10-06T10:00:00.000Z",
    dismissedAt: null,
    dismissedBy: null,
    ...overrides,
  });

  beforeEach(() => {
    vi.mocked(checkActions.recheckDocumentAction).mockReset().mockResolvedValue({ success: true });
    vi.mocked(checkActions.dismissCheckAction).mockReset().mockResolvedValue({ success: true });
    router.refresh.mockReset();
  });

  it("shows what the AI warns of, and lets staff mark it as seen or ask again", async () => {
    renderScreen({ order: { ...orderDetail, checks: [check()] } });
    const card = within(screen.getByRole("region", { name: "Revisión de documentos con IA" }));
    expect(card.getByText("2 avisos")).toBeInTheDocument();
    expect(card.getByText("Importes que no coinciden")).toBeInTheDocument();
    expect(card.getByText("El PDF dice 3.300 €; el pedido, 3.120 €.")).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Pedido PED-049 · v1" })).toHaveAttribute("href", "/dashboard/projects/p-1/compras/order-49");
    await userEvent.click(card.getByRole("button", { name: "Visto" }));
    expect(checkActions.dismissCheckAction).toHaveBeenCalledWith("chk-1");
    // The buttons stay disabled until the dismissal settles.
    const recheck = card.getByRole("button", { name: "Revisar de nuevo Pedido PED-049 · v2" });
    await waitFor(() => expect(recheck).toBeEnabled());
    await userEvent.click(recheck);
    expect(checkActions.recheckDocumentAction).toHaveBeenCalledWith("chk-1");
  });

  it("re-reads the page while a review is under way, and offers viewers nothing to do", () => {
    vi.useFakeTimers();
    renderScreen({ order: { ...orderDetail, checks: [check({ status: "running", findings: [], checkedAt: null })] }, canManage: false });
    expect(screen.getByText("Revisando…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Visto" })).not.toBeInTheDocument();
    vi.advanceTimersByTime(5_000);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("says when the monthly AI limit left it unreviewed, and once it is seen", () => {
    renderScreen({
      order: {
        ...orderDetail,
        checks: [
          check({ id: "chk-2", status: "skipped", reason: "ai_limit", findings: [], checkedAt: null }),
          check({ dismissedAt: "2026-10-07T10:00:00.000Z", dismissedBy: "Laura Pérez" }),
        ],
      },
    });
    expect(screen.getByText("Sin revisar")).toBeInTheDocument();
    expect(screen.getByText(/límite mensual de IA/)).toBeInTheDocument();
    expect(screen.getByText("Visto por Laura Pérez el 7 oct 2026")).toBeInTheDocument();
  });
});
