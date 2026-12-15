import { and, db, eq, inArray, projects, purchaseInvoices, purchaseOrderLines, purchaseOrders, sql } from "@repo/db";
import { canEdit, type Ctx } from "./context";
import {
  countsAsContracted,
  supplierCodeOf,
  UNCONTRACTED_STATUSES,
  type PurchaseInvoiceListItem,
  type PurchaseOrderListItem,
  type PurchasePayment,
  type PurchaseSupplierItem,
  type SupplierContractLine,
  type SupplierDocCounts,
  type SupplierDocRow,
  type SupplierDocumentation,
  type SupplierLineOrder,
  type SupplierObraContracts,
  type SupplierProfile,
  type SupplierPurchasing,
  type SupplierWorkerRow,
  type TenantSuppliers,
} from "./contract";
import { contractTotals } from "./control-calc";
import { groupBy } from "./obra-data";
import { todayInSpain } from "./obra-calc";
import { projectIdsInTenant, projectsInTenant } from "./project-client";
import { isOwed, purchaseProgress } from "./purchase-calc";
import { loadDocuments } from "./purchase-document-data";
import {
  buildInvoices,
  invoicingByLine,
  itemsOfOrder,
  loadInvoices,
  loadMilestones,
  loadPayments,
  orderMilestones,
  type BuiltInvoices,
} from "./purchase-invoice-data";
import { byUrgency, sumOwed } from "./purchase-invoices";
import { contractLinesOf, lineContracting, lineInvoicing, loadOrders, toListItem } from "./purchasing";
import {
  docAvailability,
  docState,
  maskIdNumber,
  requirement,
  requirementsFor,
  standing,
  workerAvailability,
  workerName,
  type DocumentRequirement,
} from "./subcontractor-rules";
import { fail, loadNetwork, type CompanyRow, type Network } from "./subcontractor-network";

// ─── Suppliers (Compras › Proveedores) ───────────────────────────────────────
// Every Subcontratas company as Compras sees it: what it was ordered across
// the obras, invoiced and paid (without VAT, as compared with the cost), what
// is owed (with VAT, as Facturas and Pagos show it), and how its CAE
// documents stand, in the three words of the functional document (available,
// pending, expired). One supplier's page adds its data, its placed orders by
// obra and budget line (with each order's milestones, invoices and proofs of
// payment) and its documents and workers. Read-only: orders, invoices and
// payments are written in their own sections, the company's data and CAE on
// its Subcontratas ficha. Staff only.
// ─────────────────────────────────────────────────────────────────────────────

type Company = Pick<CompanyRow, "id" | "legalName" | "kind" | "suppliesOnly" | "supplierNumber" | "taxId">;
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

/** One supplier's figures from its orders and its invoices (built), with its documents' counts (null: no CAE). */
function supplierItem(
  ctx: Ctx,
  company: Company,
  net: Pick<Network, "status">,
  docs: SupplierDocCounts | null,
  orders: PurchaseOrderListItem[],
  invoices: PurchaseInvoiceListItem[],
  built: BuiltInvoices,
): PurchaseSupplierItem {
  const live = orders.filter((o) => o.status !== "cancelled");
  // Each invoice with its credit notes, without VAT.
  const bases = invoices.flatMap((i) => (i.kind === "invoice" ? [built.groups.get(i.id)?.settlement.base] : [])).filter((b) => !!b);
  const owed = invoices.filter((i) => i.kind === "invoice" && isOwed(i.state));
  const orderedOn = live.map((o) => o.orderedOn ?? todayInSpain(new Date(o.createdAt))).sort();
  return {
    id: company.id,
    legalName: company.legalName,
    supplierCode: supplierCodeOf(company.supplierNumber),
    taxId: canEdit(ctx.role) ? company.taxId : maskIdNumber(company.taxId),
    kind: company.kind,
    suppliesOnly: company.suppliesOnly,
    caeStatus: net.status(company.id).status,
    docs,
    orders: live.length,
    projects: new Set(live.map((o) => o.projectId)).size,
    contractedCents: sum(live.filter((o) => countsAsContracted(o.status)).map((o) => o.amountCents)),
    invoicedCents: sum(bases.map((b) => b.invoicedCents)),
    paidCents: sum(bases.map((b) => b.paidCents)),
    outstandingCents: sumOwed(owed),
    overdueCents: sumOwed(owed.filter((i) => i.state === "overdue")),
    retainedCents: sum(invoices.map((i) => i.retainedCents)),
    lastOrderOn: orderedOn.at(-1) ?? null,
  };
}

/** Owed first (most first), then by what was contracted, then by name. */
const byAttention = (a: PurchaseSupplierItem, b: PurchaseSupplierItem) =>
  b.outstandingCents - a.outstandingCents || b.contractedCents - a.contractedCents || a.legalName.localeCompare(b.legalName, "es");

/** Every company of the tenant as a supplier: those owed first. */
export async function listSuppliers(ctx: Ctx): Promise<TenantSuppliers> {
  const today = todayInSpain();
  const [orders, invoices, net] = await Promise.all([
    loadOrders(ctx.tenantId),
    loadInvoices(ctx.tenantId, undefined, { lines: false }),
    // Their own and their obras' documents (no workers, nor theirs): each one's are counted.
    loadNetwork(ctx.tenantId, undefined, { workers: false, workerDocuments: false }),
  ]);
  const built = buildInvoices(invoices, today);
  const ordersBy = groupBy(
    orders.map((o) => toListItem(o, null, today)),
    (o) => o.subcontractorId,
  );
  const invoicesBy = groupBy([...built.items.values()], (i) => i.subcontractorId);
  const suppliers = net.companies
    .map((c) =>
      supplierItem(
        ctx,
        c,
        net,
        c.suppliesOnly ? null : countsOf(documentRows(net, c.id).documents),
        ordersBy.get(c.id) ?? [],
        invoicesBy.get(c.id) ?? [],
        built,
      ),
    )
    .sort(byAttention);
  const overdue = suppliers.filter((s) => s.overdueCents > 0);
  return {
    suppliers,
    summary: {
      active: suppliers.filter((s) => s.orders > 0).length,
      contractedCents: sum(suppliers.map((s) => s.contractedCents)),
      outstandingCents: sum(suppliers.map((s) => s.outstandingCents)),
      overdueCents: sum(overdue.map((s) => s.overdueCents)),
      overdueSuppliers: overdue.length,
      retainedCents: sum(suppliers.map((s) => s.retainedCents)),
    },
    canManage: canEdit(ctx.role),
  };
}

/**
 * One supplier: its figures and data, its placed orders by obra and budget line, its documentation, its invoices
 * (owed first) and payments.
 */
export async function getSupplierPurchasing(ctx: Ctx, subcontractorId: string): Promise<SupplierPurchasing> {
  const today = todayInSpain();
  const ofInvoices = eq(purchaseInvoices.subcontractorId, subcontractorId);
  const ofOrders = eq(purchaseOrders.subcontractorId, subcontractorId);
  // Every load is scoped to the tenant: another tenant's company loads nothing.
  const [net, loaded, invoices, payments, milestones] = await Promise.all([
    loadNetwork(ctx.tenantId, subcontractorId),
    loadOrders(ctx.tenantId, ofOrders, { documents: true }),
    loadInvoices(ctx.tenantId, ofInvoices),
    loadPayments(ctx.tenantId, ofInvoices),
    loadMilestones(ctx.tenantId, ofOrders),
  ]);
  const company = net.companies[0];
  if (!company) fail("not_found");
  const built = buildInvoices(invoices, today);
  const items = [...built.items.values()].sort(byUrgency);
  const orders = loaded.map((o) => toListItem(o, null, today));
  const placed = loaded.filter((o) => countsAsContracted(o.order.status));
  const documentation = company.suppliesOnly ? null : documentationOf(net, company.id);
  const contracts = await contractsByObra(ctx, placed, built, payments, milestones);
  return {
    supplier: supplierItem(ctx, company, net, documentation && countsOf(documentation.documents), orders, items, built),
    profile: profileOf(company, placed.map((o) => o.order)),
    orders,
    contracts,
    deviation: deviationOf(contracts),
    documentation,
    invoices: items,
    payments,
    canManage: canEdit(ctx.role),
    today,
  };
}

// ─── Its data ────────────────────────────────────────────────────────────────

type OrderRow = Awaited<ReturnType<typeof loadOrders>>[number]["order"];
/** Each value once, in order; unset ones aside. */
const distinct = <T extends string | number>(values: (T | null)[]) =>
  [...new Set(values.filter((v): v is T => v !== null))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

function profileOf(c: CompanyRow, placed: OrderRow[]): SupplierProfile {
  return {
    trades: c.trades,
    address: c.address,
    postalCode: c.postalCode,
    city: c.city,
    province: c.province,
    legalRep: c.legalRep,
    siteContact: c.siteContact,
    siteContactPhone: c.siteContactPhone,
    phone: c.phone,
    email: c.email,
    createdAt: c.createdAt.toISOString(),
    terms: {
      paymentDays: distinct(placed.map((o) => o.paymentDays)),
      retentionBp: distinct(placed.map((o) => o.retentionBp)),
      vatKinds: distinct(placed.map((o) => o.vatKind)),
    },
  };
}

// ─── Its contracts, by obra and budget line ──────────────────────────────────

type Loaded = Awaited<ReturnType<typeof loadOrders>>[number];

/**
 * What each of these budget lines has contracted in all, every supplier's placed orders on live obras counted, and
 * whether one closes it: one grouped query.
 */
async function lineTotals(tenantId: string, lineageIds: string[]) {
  const rows = await db
    .select({
      lineageId: purchaseOrderLines.lineageId,
      contractedCents: sql<number>`sum(${purchaseOrderLines.amountCents})::bigint`.mapWith(Number),
      closed: sql<boolean>`bool_or(${purchaseOrderLines.closesLine})`,
    })
    .from(purchaseOrderLines)
    .innerJoin(purchaseOrders, and(eq(purchaseOrders.id, purchaseOrderLines.orderId), eq(purchaseOrders.tenantId, tenantId)))
    .where(
      and(
        eq(purchaseOrderLines.tenantId, tenantId),
        inArray(purchaseOrderLines.lineageId, lineageIds),
        inArray(purchaseOrders.projectId, projectIdsInTenant(tenantId)),
        sql`not (${inArray(purchaseOrders.status, [...UNCONTRACTED_STATUSES])})`,
      ),
    )
    .groupBy(purchaseOrderLines.lineageId);
  return new Map(rows.map((r) => [r.lineageId, { contractedCents: r.contractedCents, closed: r.closed }]));
}

/** The order as every line it contracts shows it: built once, shared by its lines. */
function orderView(
  o: Loaded,
  built: BuiltInvoices,
  payments: PurchasePayment[],
  milestones: Awaited<ReturnType<typeof loadMilestones>>,
  documents: Awaited<ReturnType<typeof loadDocuments>>,
): SupplierLineOrder {
  return {
    id: o.order.id,
    number: o.order.number,
    kind: o.order.kind,
    status: o.order.status,
    description: o.order.description,
    milestones: orderMilestones(milestones.get(o.order.id) ?? [], built),
    invoices: [...itemsOfOrder(built, o.order.id)]
      .reverse()
      .map((i) => ({ id: i.id, number: i.number, state: i.state, issuedOn: i.issuedOn, baseCents: i.baseCents })),
    payments: [...payments]
      .reverse()
      .map((p) => ({ id: p.id, invoiceId: p.invoiceId, paidOn: p.paidOn, amountCents: p.amountCents, hasProof: p.file !== null })),
    documents: (documents.get(o.order.id) ?? []).map((d) => ({
      id: d.id,
      title: d.title,
      versionId: d.versions[0]?.id ?? null,
      versions: d.versions.length,
    })),
  };
}

/**
 * The supplier's placed orders by obra and budget line. A line's cost, contracting and deviation are the line's,
 * every supplier's orders counted (so a line shared with another supplier never shows a false saving); what is
 * contracted, invoiced and paid, and the progress, are this supplier's. The line's order shows the whole order's
 * milestones: they are the contract's payment schedule, not new lines, and count once.
 */
async function contractsByObra(
  ctx: Ctx,
  placed: Loaded[],
  built: BuiltInvoices,
  payments: PurchasePayment[],
  milestones: Awaited<ReturnType<typeof loadMilestones>>,
): Promise<SupplierObraContracts[]> {
  const projectIds = [...new Set(placed.map((o) => o.order.projectId))];
  if (projectIds.length === 0) return [];
  const [projectRows, totals, documents, budgets] = await Promise.all([
    db.query.projects.findMany({
      where: and(projectsInTenant(ctx.tenantId), inArray(projects.id, projectIds)),
      columns: { id: true, ref: true, address: true },
      with: { client: { columns: { name: true, email: true } } },
    }),
    lineTotals(ctx.tenantId, [...new Set(placed.flatMap((o) => o.lines.map((l) => l.lineageId)))]),
    loadDocuments(
      ctx.tenantId,
      placed.map((o) => o.order.id),
    ),
    contractLinesOf(ctx.tenantId, projectIds),
  ]);
  const byLine = invoicingByLine(built);
  const paymentsOf = groupBy(payments, (p) => p.orderId);
  const placedOf = groupBy(placed, (o) => o.order.projectId);

  const obras = projectRows.map((project): SupplierObraContracts => {
    const budget = budgets.get(project.id) ?? new Map();
    const mine = new Map<string, { chapterCode: string; contractedCents: number; orders: SupplierLineOrder[] }>();
    for (const o of placedOf.get(project.id) ?? []) {
      const view = orderView(o, built, paymentsOf.get(o.order.id) ?? [], milestones, documents);
      for (const line of o.lines) {
        const entry = mine.get(line.lineageId) ?? { chapterCode: line.chapterCode, contractedCents: 0, orders: [] };
        entry.contractedCents += line.amountCents;
        entry.orders.push(view);
        mine.set(line.lineageId, entry);
      }
    }
    const lines = [...mine].map(([lineageId, entry]): SupplierContractLine => {
      const budgetLine = budget.get(lineageId);
      const total = totals.get(lineageId) ?? { contractedCents: entry.contractedCents, closed: false };
      const invoicing = byLine.get(lineageId);
      return {
        lineageId,
        chapterCode: budgetLine?.chapterCode ?? entry.chapterCode,
        code: budgetLine?.code ?? null,
        description: budgetLine?.description ?? null,
        costCents: budgetLine?.amountCents ?? null,
        contractedCents: entry.contractedCents,
        othersCents: total.contractedCents - entry.contractedCents,
        ...(budgetLine
          ? lineContracting(budgetLine.amountCents, total)
          : { contracting: total.closed ? "closed" : "open", deviationCents: null, deviationBp: null, uncontractedCents: 0 }),
        // Its own part is all ordered: nothing more to contract from it.
        progress: purchaseProgress({
          contracted: true,
          closed: true,
          contractedCents: entry.contractedCents,
          invoicedCents: invoicing?.invoicedCents ?? 0,
          hasInvoices: invoicing !== undefined,
          settled: invoicing?.settled ?? true,
        }) as SupplierContractLine["progress"],
        ...lineInvoicing(invoicing),
        orders: entry.orders.sort((a, b) => a.number - b.number),
      };
    });
    return {
      projectId: project.id,
      projectRef: project.ref,
      projectAddress: project.address,
      clientName: project.client ? (project.client.name ?? project.client.email) : null,
      lines: lines.sort(
        (a, b) => a.chapterCode.localeCompare(b.chapterCode) || (a.code ?? "").localeCompare(b.code ?? "", "es", { numeric: true }),
      ),
    };
  });
  // The newest obra first (its ref counts up).
  return obras.sort((a, b) => b.projectRef.localeCompare(a.projectRef, "es", { numeric: true }));
}

/** The deviation of its closed lines that it contracts alone, by `contractTotals`. */
function deviationOf(contracts: SupplierObraContracts[]): SupplierPurchasing["deviation"] {
  const own = contracts.flatMap((obra) => obra.lines).filter((l) => l.othersCents === 0 && l.costCents !== null);
  const { closedLines, deviationCents, deviationBp } = contractTotals(
    own.map((l) => ({ lineageId: l.lineageId, amountCents: l.costCents! })),
    new Map(own.map((l) => [l.lineageId, { contractedCents: l.contractedCents, closed: l.contracting === "closed" }])),
  );
  return { closedLines, deviationCents, deviationBp };
}

// ─── Its documentation ───────────────────────────────────────────────────────

const COMPANY_REQUIREMENTS = requirementsFor("company");
const WORKER_REQUIREMENTS = requirementsFor("worker");
const PSS = requirement("adhesion_pss")!;

const countsOf = (rows: { availability: SupplierDocRow["availability"] }[]): SupplierDocCounts => {
  const counts: SupplierDocCounts = { available: 0, pending: 0, expired: 0 };
  for (const { availability } of rows) counts[availability]++;
  return counts;
};

/**
 * A company's documents as one library: its mandatory ones (each counts on every obra it works on), its optional
 * ones ever asked or uploaded, and each obra's adhesion to its PSS. What doesn't apply ("No aplica") is left out.
 * Availability follows the rules' standing: a renewal waiting for review doesn't undo the version still in date.
 */
function documentRows(net: Network, subcontractorId: string): Pick<SupplierDocumentation, "obras" | "documents"> {
  const docRow = (req: DocumentRequirement, projectId: string | null, projectRef: string | null): SupplierDocRow | null => {
    const doc = net.doc(subcontractorId, null, projectId, req.id);
    const facts = net.facts(doc);
    const { state, daysLeft } = docState(req.id, facts, net.today);
    if (!req.mandatory && state === "missing") return null;
    const availability = docAvailability(standing(req.id, facts, net.today));
    if (!availability) return null;
    const version = doc ? net.versions.get(doc.id) : undefined;
    return {
      requirementId: req.id as SupplierDocRow["requirementId"],
      documentId: doc?.id ?? null,
      projectId,
      projectRef,
      state,
      availability,
      expiresAt: facts?.expiresAt ?? null,
      daysLeft,
      versionId: version?.id ?? null,
      versions: version?.version ?? 0,
    };
  };
  const obras = net
    .assignmentsOf(subcontractorId)
    .map((a) => net.projectsById.get(a.projectId)!)
    .sort((a, b) => a.ref.localeCompare(b.ref, "es", { numeric: true }));
  return {
    obras: obras.map((p) => ({ projectId: p.id, projectRef: p.ref, projectAddress: p.address })),
    documents: [
      ...COMPANY_REQUIREMENTS.map((req) => docRow(req, null, null)),
      ...obras.map((p) => docRow(PSS, p.id, p.ref)),
    ].filter((row) => row !== null),
  };
}

/** Its documents, and its workers each by their own documents (`workerAvailability`). */
function documentationOf(net: Network, subcontractorId: string): SupplierDocumentation {
  const workers = net.workersOf(subcontractorId).map((w): SupplierWorkerRow => {
    const docs = net.factsOf(subcontractorId, w.id);
    const { availability, reasons } = workerAvailability({ docs, roles: w.roles, today: net.today });
    return {
      id: w.id,
      name: workerName(w),
      idDocumentMasked: maskIdNumber(w.idDocument),
      category: w.category,
      trade: w.trade,
      availability,
      docsAvailable: WORKER_REQUIREMENTS.filter(
        (req) => docAvailability(standing(req.id, docs.get(req.id), net.today)) === "available",
      ).length,
      reasons,
    };
  });
  return { ...documentRows(net, subcontractorId), workers };
}
