import type { COLUMN_VALUES } from "@repo/db/schema";
import { fromCalendarDate, toCalendarDate } from "./calendar";
import type { BudgetRevisionStatus, Hito, MilestoneState } from "./contract";
import { amountCents, customerCode, issueRef, orderLabel, supplierCodeOf, warrantyRef } from "./contract";
import { formatDateTime } from "./format";
import { todayInSpain, unitPrice } from "./obra-calc";
import { hasDeleted, type ProjectRecords } from "./project-export-data";
import { byId } from "./project-export-files";
import { withTotals } from "./purchase-calc";
import type { OrderEventAction } from "./purchasing";
import type { QuoteEventAction } from "./supplier-offer-data";

// ─── The Excel workbook of a project's download ───────────────────────────────
// The project's records for a person to read and filter: a sheet per subject,
// in Spanish, with real dates and euros. What a sheet leaves out is in the
// download's datos.json, which has every row in full.
// ─────────────────────────────────────────────────────────────────────────────

type Kind = "text" | "money" | "date" | "number" | "percent";
type Cell = string | number | boolean | null | undefined;
type Column<R> = [header: string, value: (row: R) => Cell, kind?: Kind];
type Sheet = { name: string; columns: { header: string; kind: Kind }[]; rows: Cell[][] };

function sheet<R>(name: string, rows: R[], columns: Column<R>[]): Sheet {
  return {
    name,
    columns: columns.map(([header, , kind = "text"]) => ({ header, kind })),
    rows: rows.map((row) => columns.map(([, value]) => value(row))),
  };
}

/** The words a column with a CHECK holds, each with its label: one missing or too many fails the type check. */
type Of<K extends keyof typeof COLUMN_VALUES> = Record<(typeof COLUMN_VALUES)[K][number], string>;

/** The stored codes in Spanish, by what they are of, worded as the portal does. */
const LABELS = {
  revision: { draft: "Borrador", issued: "Emitida", accepted: "Aceptada", rejected: "Rechazada", superseded: "Sustituida" } satisfies Record<BudgetRevisionStatus, string>,
  hito: { pending: "Pendiente", reached: "Hito alcanzado, sin facturar", requested: "Hito alcanzado y facturar", invoiced: "Factura emitida", collected: "Cobrado" } satisfies Record<MilestoneState, string>,
  plan: { draft: "Sin aprobar", approved: "Vigente", superseded: "Sustituida" } satisfies Of<"planningStatus">,
  issueKind: { issue: "Incidencia", change: "Cambio" } satisfies Of<"issueKind">,
  issueParty: { client: "Cliente", subcontractor: "Subcontrata", own: "Propia empresa", other: "Otro" } satisfies Of<"issueParty">,
  issueStatus: { pending: "Pendiente", review: "En revisión", resolved: "Resuelta" } satisfies Of<"issueStatus">,
  orderKind: { material: "Material", subcontract: "Subcontrato" } satisfies Of<"purchaseKind">,
  order: {
    pending: "Pedido en tramitación",
    ordered: "Pedido hecho",
    confirmed: "Confirmado",
    in_transit: "En tránsito",
    delivered: "Entregado",
    contracted: "Contratado",
    finished: "Finalizado",
    cancelled: "Cancelado",
  } satisfies Of<"purchaseMaterialStatus" | "purchaseSubcontractStatus">,
  invoiceKind: { invoice: "Factura", credit_note: "Abono" } satisfies Of<"purchaseInvoiceKind">,
  vat: { vat21: "21 %", vat10: "10 %", reverse_charge: "Inversión del sujeto pasivo", exempt: "Exenta" } satisfies Of<"purchaseVatKind">,
  review: { pending_review: "Pendiente de revisión", approved: "Aprobada", incident: "Con incidencia" } satisfies Of<"purchaseInvoiceApproval">,
  method: { transfer: "Transferencia", confirming: "Confirming", promissory_note: "Pagaré", direct_debit: "Recibo domiciliado" } satisfies Of<"purchasePaymentMethod">,
  offer: { received: "Pendiente de selección", approved: "Oferta aprobada", cancelled: "Cancelada" } satisfies Of<"supplierOfferStatus">,
  company: { company: "Sociedad", self_employed: "Autónomo" },
  claimKind: { finishes: "Acabados", plumbing: "Fontanería", electrical: "Electricidad", carpentry: "Carpintería", damp: "Humedades", other: "Otro" } satisfies Of<"warrantyKind">,
  room: {
    bathroom: "Baño",
    kitchen: "Cocina",
    living_room: "Salón",
    bedroom: "Dormitorio",
    hall: "Entrada y pasillos",
    exterior: "Exterior",
    other: "Otra estancia",
  } satisfies Of<"warrantyRoom">,
  claim: {
    received: "Recibida",
    in_review: "En revisión",
    scheduled: "Visita programada",
    resolved: "Resuelta",
    rejected: "No aceptada",
    cancelled: "Cancelada",
  } satisfies Of<"warrantyStatus">,
  // What the histories log.
  customerEvent: { created: "Cliente creado", updated: "Datos modificados", file_added: "Documento añadido", app_account_linked: "Cuenta de la app vinculada" } satisfies Of<"customerEventAction">,
  hitoEvent: {
    acta_uploaded: "Acta subida",
    acta_removed: "Acta quitada",
    invoice_uploaded: "Factura subida",
    invoice_removed: "Factura quitada",
    payment_registered: "Cobro registrado",
    payment_cancelled: "Cobro anulado",
    invoice_requested: "Hito alcanzado y facturar",
    invoice_request_withdrawn: "Vuelto a pendiente",
  } satisfies Of<"hitoEventAction">,
  progressEvent: { start: "Inicio real", finish: "Fin real", correct_start: "Corrección de inicio real", correct_finish: "Corrección de fin real" } satisfies Of<"progressEventKind">,
  orderEvent: {
    created: "Pedido creado",
    updated: "Datos modificados",
    status: "Cambio de estado",
    lines: "Partidas modificadas",
    milestones: "Hitos de pago modificados",
    amended: "Modificado firmado",
    document_added: "Documento añadido",
    document_version_added: "Nueva versión de un documento",
    document_removed: "Documento quitado",
    document_restored: "Documento restaurado",
    invoice_created: "Factura registrada",
    invoice_updated: "Factura modificada",
    invoice_reviewed: "Factura revisada",
    invoice_file_added: "Nueva versión del PDF de una factura",
    invoice_deleted: "Factura eliminada",
    invoice_restored: "Factura restaurada",
    payment_added: "Pago registrado",
    payment_deleted: "Pago quitado",
    payment_restored: "Pago restaurado",
    // From when an order had a single file.
    file_added: "Documento añadido",
    file_removed: "Documento quitado",
  } satisfies Record<OrderEventAction | "file_added" | "file_removed", string>,
  quoteEvent: {
    created: "Solicitud creada",
    files_added: "Documentos añadidos",
    offer_registered: "Oferta registrada",
    offer_approved: "Oferta aprobada por el técnico",
    offer_cancelled: "Oferta anulada",
    approval_reopened: "Pedido cancelado: la oferta vuelve a estar pendiente de selección",
    approval_restored: "Pedido reactivado: la oferta vuelve a estar aprobada en él",
    cancelled: "Solicitud cancelada",
  } satisfies Record<QuoteEventAction, string>,
  claimEvent: { created: "Solicitud enviada", photo_added: "Foto añadida", updated: "Solicitud actualizada", cancelled: "Cancelada por el cliente" } satisfies Of<"warrantyEventAction">,
};
/** A code's label; one this version doesn't know is shown as it is. */
const es = (of: keyof typeof LABELS, code: string | null) => (code === null ? null : ((LABELS[of] as Record<string, string>)[code] ?? code));
const yes = (value: boolean) => (value ? "Sí" : "No");

const sumOf = <T>(rows: T[], amount: (row: T) => number) => rows.reduce((sum, row) => sum + amount(row), 0);
const sorted = <T>(rows: T[], ...keys: ((row: T) => string | number | Date | null)[]) =>
  [...rows].sort((a, b) => {
    for (const key of keys) {
      const [x, y] = [key(a) ?? "", key(b) ?? ""];
      if (x < y) return -1;
      if (x > y) return 1;
    }
    return 0;
  });

/** Every sheet. `hitos` are the portal's own (their amounts and states are worked out, not stored). */
export function projectSheets(r: ProjectRecords, hitos: Hito[]): Sheet[] {
  const people = byId(r.users);
  const who = (id: string | null) => (id ? (people.get(id)?.name ?? people.get(id)?.email ?? null) : null);
  const day = (at: Date | null) => at && todayInSpain(at);
  // Only a download that carries deleted rows has a column for them.
  const withDeleted = hasDeleted(r);
  const deleted = withDeleted ? ([["Eliminado el", (row: { deletedAt: Date | null }) => day(row.deletedAt), "date"]] satisfies Column<{ deletedAt: Date | null }>[]) : [];

  const revisions = byId(r.budgetRevisions);
  const chapters = byId(r.budgetChapters);
  const lines = r.budgetLines.map((line) => {
    const chapter = chapters.get(line.chapterId)!;
    const revision = revisions.get(chapter.revisionId)!;
    const priceCents = unitPrice(line.unitPriceCents, revision);
    return {
      ...line,
      chapter,
      revision,
      costCents: amountCents(line.quantityMilli, line.unitPriceCents),
      unitSaleCents: priceCents,
      saleCents: amountCents(line.quantityMilli, priceCents),
    };
  });
  const inOrder = sorted(lines, (l) => l.revision.number, (l) => l.chapter.position, (l) => l.position);
  // An order names its lines by lineage: what the newest revision calls them.
  const lineage = new Map(inOrder.map((l) => [l.lineageId ?? l.id, l]));
  // A chapter's name, as the contract has it, else the newest budget.
  const contract = r.budgetRevisions.find((x) => x.status === "accepted");
  const chapterNames = new Map(sorted(r.budgetChapters, (c) => (c.revisionId === contract?.id ? Infinity : revisions.get(c.revisionId)!.number)).map((c) => [c.code, c.name]));

  const companies = byId(r.subcontractors);
  const company = (id: string | null) => (id ? (companies.get(id)?.legalName ?? null) : null);
  const orders = byId(r.purchaseOrders);
  const orderRef = (id: string) => orderLabel(orders.get(id)!.number);
  const invoices = byId(r.purchaseInvoices);
  const quotes = byId(r.supplierQuotes);
  const plans = byId(r.planningVersions);
  const hitoRows = byId(r.obraHitos);
  const claims = byId(r.warrantyClaims);

  const facts: [string, Cell][] = r.projects.flatMap((p) => [
    ["Referencia", p.ref],
    ["Dirección", p.address],
    ["Inicio", toCalendarDate(p.startDate)],
    ["Entrega", toCalendarDate(p.completionDate)],
    ["Fase (1 a 8)", p.obraStage],
    ["Jefe de obra", who(p.siteManagerUserId)],
    ["Cuenta de la app del cliente", p.clientUserId ? (people.get(p.clientUserId)?.email ?? null) : null],
    ["Creado", formatDateTime(p.createdAt, "es")],
  ] satisfies [string, Cell][]);

  const history = sorted(
    [
      ...r.customerEvents.map((e) => ({ at: e.createdAt, subject: "Cliente", action: es("customerEvent", e.action), user: e.userId, note: null })),
      ...r.obraHitoEvents.map((e) => ({ at: e.createdAt, subject: hitoRows.get(e.hitoId)!.code, action: es("hitoEvent", e.action), user: e.userId, note: null })),
      ...r.obraProgressEvents.map((e) => ({ at: e.recordedAt, subject: `Capítulo ${e.chapterCode}`, action: es("progressEvent", e.kind), user: e.recordedById, note: [e.newDate, e.note].filter(Boolean).join(" · ") })),
      ...r.purchaseOrderEvents.map((e) => ({ at: e.createdAt, subject: orderRef(e.orderId), action: es("orderEvent", e.action), user: e.userId, note: e.note })),
      ...r.supplierQuoteEvents.map((e) => ({ at: e.createdAt, subject: `Oferta ${quotes.get(e.quoteId)!.subject}`, action: es("quoteEvent", e.action), user: e.userId, note: e.note })),
      ...r.warrantyClaimEvents.map((e) => ({ at: e.createdAt, subject: warrantyRef(claims.get(e.claimId)!.number), action: es("claimEvent", e.action), user: e.userId, note: null })),
    ],
    (e) => e.at,
  );

  return [
    sheet("Proyecto", facts, [["Dato", ([label]) => label], ["Valor", ([, value]) => value]]),
    sheet("Cliente", r.customers, [
      ["Código", (c) => customerCode(c.number)],
      ["Nombre", (c) => c.firstName],
      ["Apellidos", (c) => c.surnames],
      ["NIF / CIF", (c) => c.taxId],
      ["Correo", (c) => c.email],
      ["Teléfono", (c) => c.phone],
      ["Dirección", (c) => c.address],
      ["Código postal", (c) => c.postalCode],
      ["Localidad", (c) => c.city],
      ["Provincia", (c) => c.province],
    ]),
    sheet("Revisiones", sorted(r.budgetRevisions, (x) => x.number), [
      ["Revisión", (x) => x.number, "number"],
      ["Estado", (x) => es("revision", x.status)],
      ["Motivo del cambio", (x) => x.changeReason],
      ["Emitida", (x) => x.issuedOn, "date"],
      ["Aceptada", (x) => x.acceptedOn, "date"],
      ["Gastos asociados", (x) => x.overheadBp / 10_000, "percent"],
      ["Beneficio industrial", (x) => x.profitBp / 10_000, "percent"],
      ["Coste de los capítulos (sin IVA)", (x) => sumOf(lines.filter((l) => l.revision === x && l.chapter.kind === "chapter"), (l) => l.costCents), "money"],
      ["Precio de los capítulos (sin IVA)", (x) => sumOf(lines.filter((l) => l.revision === x && l.chapter.kind === "chapter"), (l) => l.saleCents), "money"],
      ["Precio de los opcionales elegidos (sin IVA)", (x) => sumOf(lines.filter((l) => l.revision === x && l.chapter.chosen), (l) => l.saleCents), "money"],
    ]),
    sheet("Presupuesto", inOrder, [
      ["Revisión", (l) => l.revision.number, "number"],
      ["Estado", (l) => es("revision", l.revision.status)],
      ["Capítulo", (l) => l.chapter.code],
      ["Nombre del capítulo", (l) => l.chapter.name],
      ["Opcional elegido", (l) => (l.chapter.kind === "option" ? yes(l.chapter.chosen === true) : null)],
      ["Partida", (l) => l.code],
      ["Descripción", (l) => l.description],
      ["Unidad", (l) => l.unit],
      ["Cantidad", (l) => l.quantityMilli / 1000, "number"],
      ["Coste unitario (sin IVA)", (l) => l.unitPriceCents, "money"],
      ["Coste (sin IVA)", (l) => l.costCents, "money"],
      ["Precio unitario (sin IVA)", (l) => l.unitSaleCents, "money"],
      ["Precio (sin IVA)", (l) => l.saleCents, "money"],
      ["Ejecutado", (l) => l.executedPct / 100, "percent"],
      ["Nota", (l) => l.note],
    ]),
    sheet("Hitos", hitos, [
      ["Hito", (h) => h.code],
      ["Nombre", (h) => h.name],
      ["Porcentaje", (h) => h.pctBp / 10_000, "percent"],
      ["Importe (sin IVA)", (h) => h.amountCents, "money"],
      ["Importe (con IVA)", (h) => h.totalCents, "money"],
      ["Estado", (h) => es("hito", h.milestoneState)],
      ["Factura", (h) => h.invoiceNumber],
      ["Fecha de factura", (h) => h.invoicedOn, "date"],
      ["Vence", (h) => h.dueOn, "date"],
      ["Cobrado (con IVA)", (h) => h.collectedCents, "money"],
      ["Pendiente de cobro (con IVA)", (h) => h.balanceCents, "money"],
    ]),
    sheet("Cobros", sorted(r.obraHitoPayments, (p) => p.paidOn), [
      ["Hito", (p) => hitoRows.get(p.hitoId)!.code],
      ["Fecha", (p) => p.paidOn, "date"],
      ["Importe (con IVA)", (p) => p.amountCents, "money"],
      ["Nota", (p) => p.note],
      ["Registrado por", (p) => who(p.createdById)],
      ["Anulado el", (p) => day(p.cancelledAt), "date"],
    ]),
    sheet("Planificación", sorted(r.planningItems, (i) => plans.get(i.versionId)!.number, (i) => i.position), [
      ["Versión", (i) => plans.get(i.versionId)!.number, "number"],
      ["Estado", (i) => es("plan", plans.get(i.versionId)!.status)],
      ["Capítulo", (i) => i.chapterCode],
      ["Nombre", (i) => chapterNames.get(i.chapterCode)],
      ["Días laborables", (i) => i.durationDays, "number"],
      ["Inicio previsto", (i) => i.plannedStart, "date"],
      ["Fin previsto", (i) => i.plannedEnd, "date"],
    ]),
    sheet("Avance", sorted(r.obraChapterProgress, (p) => p.chapterCode), [
      ["Capítulo", (p) => p.chapterCode],
      ["Nombre", (p) => chapterNames.get(p.chapterCode)],
      ["Inicio real", (p) => p.actualStart, "date"],
      ["Fin real", (p) => p.actualEnd, "date"],
    ]),
    sheet("Incidencias y cambios", sorted(r.obraIssues, (i) => i.kind, (i) => i.number), [
      ["Número", (i) => issueRef(i)],
      ["Tipo", (i) => es("issueKind", i.kind)],
      ["Fecha", (i) => i.occurredOn, "date"],
      ["Capítulo", (i) => i.chapterCode],
      ["Descripción", (i) => i.description],
      ["Parte", (i) => [es("issueParty", i.party), i.partyName].filter(Boolean).join(" · ")],
      ["Impacto en coste (sin IVA)", (i) => i.costImpactCents, "money"],
      ["Impacto en plazo (días)", (i) => i.scheduleImpactDays, "number"],
      ["Estado", (i) => es("issueStatus", i.status)],
    ]),
    sheet("Pedidos", sorted(r.purchaseOrders, (o) => o.number), [
      ["Pedido", (o) => orderLabel(o.number)],
      ["Tipo", (o) => es("orderKind", o.kind)],
      ["Proveedor", (o) => company(o.subcontractorId)],
      ["Descripción", (o) => o.description],
      ["Estado", (o) => es("order", o.status)],
      ["Importe (sin IVA)", (o) => sumOf(r.purchaseOrderLines.filter((l) => l.orderId === o.id), (l) => l.amountCents), "money"],
      ["Pedido el", (o) => o.orderedOn, "date"],
      ["Entrega prevista", (o) => o.expectedOn, "date"],
      ["Completado", (o) => o.completedOn, "date"],
      ["Notas", (o) => o.notes],
    ]),
    sheet("Pedidos por partida", sorted(r.purchaseOrderLines, (l) => orders.get(l.orderId)!.number, (l) => l.chapterCode), [
      ["Pedido", (l) => orderRef(l.orderId)],
      ["Capítulo", (l) => l.chapterCode],
      ["Partida", (l) => lineage.get(l.lineageId)?.code],
      ["Descripción", (l) => lineage.get(l.lineageId)?.description],
      ["Importe (sin IVA)", (l) => l.amountCents, "money"],
      ["Cierra la partida", (l) => yes(l.closesLine)],
    ]),
    sheet("Facturas de proveedores", sorted(r.purchaseInvoices, (i) => i.issuedOn, (i) => i.number), [
      ["Número", (i) => i.number],
      ["Tipo", (i) => es("invoiceKind", i.kind)],
      ["Pedido", (i) => orderRef(i.orderId)],
      ["Proveedor", (i) => company(i.subcontractorId)],
      ["Fecha", (i) => i.issuedOn, "date"],
      ["Vence", (i) => i.dueOn, "date"],
      ["Base (sin IVA)", (i) => i.baseCents, "money"],
      ["Tipo de IVA", (i) => es("vat", i.vatKind)],
      ["IVA", (i) => i.vatCents, "money"],
      ["IRPF", (i) => i.irpfCents, "money"],
      ["Total (con IVA)", (i) => withTotals(i).totalCents, "money"],
      ["Retención de garantía", (i) => i.retentionCents, "money"],
      ["Revisión", (i) => es("review", i.approvalStatus)],
      ["Notas", (i) => i.notes],
      ...deleted,
    ]),
    sheet("Pagos a proveedores", sorted(r.purchasePayments, (p) => p.paidOn), [
      ["Fecha", (p) => p.paidOn, "date"],
      ["Proveedor", (p) => company(invoices.get(p.invoiceId)!.subcontractorId)],
      ["Factura", (p) => invoices.get(p.invoiceId)!.number],
      ["Pedido", (p) => orderRef(invoices.get(p.invoiceId)!.orderId)],
      ["Importe (con IVA)", (p) => p.amountCents, "money"],
      ["Forma de pago", (p) => es("method", p.method)],
      ["Referencia", (p) => p.reference],
      ...deleted,
    ]),
    sheet("Ofertas", sorted(r.supplierOffers, (o) => o.receivedOn, (o) => o.code), [
      ["Oferta", (o) => o.code],
      ["Proveedor", (o) => company(quotes.get(o.quoteId)!.subcontractorId)],
      ["Asunto", (o) => quotes.get(o.quoteId)!.subject],
      ["Solicitada", (o) => quotes.get(o.quoteId)!.requestedOn, "date"],
      ["Recibida", (o) => o.receivedOn, "date"],
      ["Importe (sin IVA)", (o) => sumOf(r.supplierOfferLines.filter((l) => l.offerId === o.id), (l) => l.amountCents), "money"],
      ["Estado", (o) => es("offer", o.status)],
      ["Pedido", (o) => (o.orderId ? orderRef(o.orderId) : null)],
    ]),
    sheet("Empresas", sorted(r.subcontractors, (c) => c.legalName), [
      ["Código", (c) => supplierCodeOf(c.supplierNumber)],
      ["Empresa", (c) => c.legalName],
      ["CIF / NIF", (c) => c.taxId],
      ["Tipo", (c) => (c.suppliesOnly ? "Proveedor de material" : es("company", c.kind))],
      ["Teléfono", (c) => c.phone],
      ["Correo", (c) => c.email],
      ["Dirección", (c) => [c.address, c.postalCode, c.city, c.province].join(", ")],
      ["Trabaja en la obra", (c) => yes(r.subcontractorAssignments.some((a) => a.subcontractorId === c.id && !a.deletedAt))],
    ]),
    sheet("Trabajadores", sorted(r.subcontractorWorkers, (w) => company(w.subcontractorId), (w) => w.surnames), [
      ["Empresa", (w) => company(w.subcontractorId)],
      ["Apellidos", (w) => w.surnames],
      ["Nombre", (w) => w.firstName],
      ["DNI / NIE", (w) => w.idDocument],
      ["Teléfono", (w) => w.phone],
    ]),
    sheet("Garantía", sorted(r.warrantyClaims, (c) => c.number), [
      ["Número", (c) => warrantyRef(c.number)],
      ["Fecha", (c) => day(c.createdAt), "date"],
      ["Tipo", (c) => es("claimKind", c.kind)],
      ["Estancia", (c) => es("room", c.room)],
      ["Descripción", (c) => c.description],
      ["Urgente", (c) => yes(c.urgent)],
      ["Estado", (c) => es("claim", c.status)],
      ["Visita", (c) => c.visitOn, "date"],
      ["Respuesta", (c) => c.answer],
    ]),
    sheet("Historial", history, [
      ["Fecha y hora", (e) => formatDateTime(e.at, "es")],
      ["Sobre", (e) => e.subject],
      ["Qué", (e) => e.action],
      ["Quién", (e) => who(e.user)],
      ["Nota", (e) => e.note],
    ]),
  ];
}

const FORMATS: Partial<Record<Kind, string>> = { money: '#,##0.00 "€"', date: "dd/mm/yyyy", percent: "0.00%" };

function cellValue(value: Cell, kind: Kind) {
  if (value === null || value === undefined || value === "") return null;
  if (kind === "money") return Number(value) / 100;
  if (kind === "date") return fromCalendarDate(String(value));
  return value;
}

/** The sheets as an .xlsx file: headings fixed at the top, with filters. */
export async function workbook(sheets: Sheet[]): Promise<Uint8Array<ArrayBuffer>> {
  // Loaded when a download needs it: it is big, and nothing else in the portal's pages does.
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  for (const { name, columns, rows } of sheets) {
    const tab = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    tab.columns = columns.map(({ header, kind }, i) => ({
      header,
      width: Math.min(60, Math.max(12, header.length + 2, ...(kind === "text" ? rows.map((row) => String(row[i] ?? "").length + 1) : []))),
      style: FORMATS[kind] ? { numFmt: FORMATS[kind] } : {},
    }));
    tab.addRows(rows.map((row) => row.map((value, i) => cellValue(value, columns[i]!.kind))));
    tab.getRow(1).font = { bold: true };
    if (rows.length > 0) tab.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  }
  return new Uint8Array(await book.xlsx.writeBuffer());
}
