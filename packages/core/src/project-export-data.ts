import {
  aiUsage,
  and,
  budgetApprovals,
  budgetChapters,
  budgetGenerations,
  budgetLines,
  budgetRevisionChanges,
  budgetRevisions,
  clientProfiles,
  customerEvents,
  customerFiles,
  customers,
  eq,
  inArray,
  isNull,
  notInArray,
  obraChapterProgress,
  obraHitoChapters,
  obraHitoChecks,
  obraHitoEvents,
  obraHitoPayments,
  obraHitoPhotos,
  obraHitos,
  obraInvoiceRequests,
  obraIssueFiles,
  obraIssues,
  obraProgressEvents,
  or,
  planningItems,
  planningVersions,
  projectDocuments,
  projectPhotos,
  projects,
  purchaseDocumentChecks,
  purchaseInvoiceFiles,
  purchaseInvoiceLines,
  purchaseInvoices,
  purchaseOrderAmendments,
  purchaseOrderDocumentVersions,
  purchaseOrderDocuments,
  purchaseOrderEvents,
  purchaseOrderLines,
  purchaseOrderMilestones,
  purchaseOrders,
  purchasePayments,
  purchaseRequestEvents,
  purchaseRequestLines,
  purchaseRequests,
  salesContractFiles,
  salesContracts,
  subcontractorAssignments,
  subcontractorDocumentVersions,
  subcontractorDocuments,
  subcontractorWorkers,
  subcontractors,
  supplierOfferLines,
  supplierOffers,
  supplierQuoteEvents,
  supplierQuoteFiles,
  supplierQuotes,
  users,
  warrantyClaimEvents,
  warrantyClaimPhotos,
  warrantyClaims,
  type AnyColumn,
} from "@repo/db";
import type { DocumentFinding } from "./contract";
import { projectInTenant, type Tx } from "./project-client";
import { SUBCONTRACTOR_REQUIREMENTS, type DocumentRequirement } from "./subcontractor-rules";

// ─── A whole project's records ────────────────────────────────────────────────
// Everything the database holds of one project, for its download
// (./project-export.ts): its own rows and what they hang from outside it (its
// customer, the companies working on it with their CAE papers). Read in two
// halves: what names and places the files, which is all the General tab's card
// needs to size the download, and the rest.
//
// Deleted rows are read too (`withoutDeleted` drops them): the admin may ask
// for them. The workers' medical documents never are: neither their files nor
// their rows. A new table under a project goes here, or in NOT_EXPORTED with
// why (packages/core/test/project-export.test.ts fails otherwise).
// ─────────────────────────────────────────────────────────────────────────────

/** Tables of a project its download leaves out, and why (the download says so too). */
export const NOT_EXPORTED = {
  projectExports: "el registro de estas descargas",
  paymentRemittanceLines: "las remesas bancarias: una remesa puede pagar varias obras y lleva cuentas bancarias",
  supplierBankAccounts: "las cuentas bancarias de los proveedores",
  subcontractorAudit: "el historial de cambios de cada subcontrata, que es de todas sus obras",
} as const;

/** Worker documents that are health data (GDPR art. 9): never in the download. */
const HEALTH_DOCUMENTS = (SUBCONTRACTOR_REQUIREMENTS as readonly DocumentRequirement[]).filter((r) => r.healthData).map((r) => r.id);

/** Runs the queries, one after another on the transaction's connection, and keeps each result under its name. */
async function together<T extends Record<string, PromiseLike<unknown>>>(queries: T) {
  const rows = await Promise.all(Object.values(queries));
  return Object.fromEntries(Object.keys(queries).map((name, i) => [name, rows[i]])) as { [K in keyof T]: Awaited<T[K]> };
}

/** The project's rows of a table, and its parents' ids as subqueries for the rows below them. */
function scope(tx: Tx, tenantId: string, projectId: string) {
  const own = (table: { tenantId: AnyColumn; projectId: AnyColumn }) => and(eq(table.tenantId, tenantId), eq(table.projectId, projectId));
  const orders = tx.select({ id: purchaseOrders.id }).from(purchaseOrders).where(own(purchaseOrders));
  return {
    own,
    orders,
    // soft-delete-ok(purchaseInvoices): reads the deleted invoices' files, lines and payments too; `withoutDeleted` drops them.
    invoices: tx.select({ id: purchaseInvoices.id }).from(purchaseInvoices).where(inArray(purchaseInvoices.orderId, orders)),
    quotes: tx.select({ id: supplierQuotes.id }).from(supplierQuotes).where(own(supplierQuotes)),
    issues: tx.select({ id: obraIssues.id }).from(obraIssues).where(own(obraIssues)),
    claims: tx.select({ id: warrantyClaims.id }).from(warrantyClaims).where(own(warrantyClaims)),
    customer: tx.select({ id: projects.customerId }).from(projects).where(projectInTenant(tenantId, projectId)),
    // The companies working on the obra: their papers go with it (a material supplier's order brings only its name).
    // soft-delete-ok(subcontractorAssignments): reads the companies taken off the obra too; `withoutDeleted` drops them.
    assigned: tx.select({ id: subcontractorAssignments.subcontractorId }).from(subcontractorAssignments).where(own(subcontractorAssignments)),
  };
}

/** The records that name and place the project's files. */
export async function loadFileRecords(tx: Tx, tenantId: string, projectId: string) {
  const { own, orders, invoices, quotes, issues, claims, customer, assigned } = scope(tx, tenantId, projectId);
  const orderDocuments = tx
    .select({ id: purchaseOrderDocuments.id })
    // soft-delete-ok(purchaseOrderDocuments): reads the deleted documents' versions too; `withoutDeleted` drops them.
    .from(purchaseOrderDocuments)
    .where(inArray(purchaseOrderDocuments.orderId, orders));
  // Of each company on the obra: its own papers, its workers' and this obra's; never another obra's nor the medical ones.
  const papers = and(
    inArray(subcontractorDocuments.subcontractorId, assigned),
    notInArray(subcontractorDocuments.requirementId, HEALTH_DOCUMENTS),
    or(isNull(subcontractorDocuments.projectId), eq(subcontractorDocuments.projectId, projectId)),
  );
  return together({
    // soft-delete-ok(projectDocuments): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    projectDocuments: tx.select().from(projectDocuments).where(own(projectDocuments)),
    // soft-delete-ok(projectPhotos): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    projectPhotos: tx.select().from(projectPhotos).where(own(projectPhotos)),
    budgetRevisions: tx.select().from(budgetRevisions).where(own(budgetRevisions)),
    obraHitos: tx.select().from(obraHitos).where(own(obraHitos)),
    obraHitoEvents: tx.select().from(obraHitoEvents).where(own(obraHitoEvents)),
    obraHitoPayments: tx.select().from(obraHitoPayments).where(own(obraHitoPayments)),
    customers: tx.select().from(customers).where(inArray(customers.id, customer)),
    customerFiles: tx.select().from(customerFiles).where(inArray(customerFiles.customerId, customer)),
    salesContracts: tx.select().from(salesContracts).where(own(salesContracts)),
    salesContractFiles: tx
      .select()
      .from(salesContractFiles)
      .where(inArray(salesContractFiles.contractId, tx.select({ id: salesContracts.id }).from(salesContracts).where(own(salesContracts)))),
    purchaseOrders: tx.select().from(purchaseOrders).where(own(purchaseOrders)),
    // soft-delete-ok(purchaseOrderDocuments): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    purchaseOrderDocuments: tx.select().from(purchaseOrderDocuments).where(inArray(purchaseOrderDocuments.orderId, orders)),
    purchaseOrderDocumentVersions: tx.select().from(purchaseOrderDocumentVersions).where(inArray(purchaseOrderDocumentVersions.documentId, orderDocuments)),
    // soft-delete-ok(purchaseInvoices): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    purchaseInvoices: tx.select().from(purchaseInvoices).where(inArray(purchaseInvoices.orderId, orders)),
    purchaseInvoiceFiles: tx.select().from(purchaseInvoiceFiles).where(inArray(purchaseInvoiceFiles.invoiceId, invoices)),
    // soft-delete-ok(purchasePayments): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    purchasePayments: tx.select().from(purchasePayments).where(inArray(purchasePayments.invoiceId, invoices)),
    supplierQuotes: tx.select().from(supplierQuotes).where(own(supplierQuotes)),
    supplierOffers: tx.select().from(supplierOffers).where(own(supplierOffers)),
    supplierQuoteFiles: tx.select().from(supplierQuoteFiles).where(inArray(supplierQuoteFiles.quoteId, quotes)),
    obraIssues: tx.select().from(obraIssues).where(own(obraIssues)),
    // soft-delete-ok(obraIssueFiles): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    obraIssueFiles: tx.select().from(obraIssueFiles).where(inArray(obraIssueFiles.issueId, issues)),
    // soft-delete-ok(subcontractorAssignments): the admin may ask for the deleted ones; `withoutDeleted` drops them otherwise.
    subcontractorAssignments: tx.select().from(subcontractorAssignments).where(own(subcontractorAssignments)),
    subcontractors: tx
      .select()
      .from(subcontractors)
      .where(
        and(
          eq(subcontractors.tenantId, tenantId),
          or(
            inArray(subcontractors.id, assigned),
            inArray(subcontractors.id, tx.select({ id: purchaseOrders.subcontractorId }).from(purchaseOrders).where(own(purchaseOrders))),
            inArray(subcontractors.id, tx.select({ id: supplierQuotes.subcontractorId }).from(supplierQuotes).where(own(supplierQuotes))),
            inArray(subcontractors.id, tx.select({ id: purchaseRequests.subcontractorId }).from(purchaseRequests).where(own(purchaseRequests))),
          ),
        ),
      ),
    subcontractorWorkers: tx.select().from(subcontractorWorkers).where(inArray(subcontractorWorkers.subcontractorId, assigned)),
    subcontractorDocuments: tx.select().from(subcontractorDocuments).where(papers),
    subcontractorDocumentVersions: tx
      .select()
      .from(subcontractorDocumentVersions)
      .where(inArray(subcontractorDocumentVersions.documentId, tx.select({ id: subcontractorDocuments.id }).from(subcontractorDocuments).where(papers))),
    warrantyClaims: tx.select().from(warrantyClaims).where(own(warrantyClaims)),
    warrantyClaimPhotos: tx.select().from(warrantyClaimPhotos).where(inArray(warrantyClaimPhotos.claimId, claims)),
  });
}
export type FileRecords = Awaited<ReturnType<typeof loadFileRecords>>;

/** The rest of the project's records. */
async function loadOtherRecords(tx: Tx, tenantId: string, projectId: string) {
  const { own, orders, invoices, quotes, claims, customer } = scope(tx, tenantId, projectId);
  const revisions = tx.select({ id: budgetRevisions.id }).from(budgetRevisions).where(own(budgetRevisions));
  const hitos = tx.select({ id: obraHitos.id }).from(obraHitos).where(own(obraHitos));
  const requests = tx.select({ id: purchaseRequests.id }).from(purchaseRequests).where(own(purchaseRequests));
  return together({
    projects: tx.select().from(projects).where(projectInTenant(tenantId, projectId)),
    clientProfiles: tx
      .select()
      .from(clientProfiles)
      .where(inArray(clientProfiles.userId, tx.select({ id: projects.clientUserId }).from(projects).where(projectInTenant(tenantId, projectId)))),
    customerEvents: tx.select().from(customerEvents).where(inArray(customerEvents.customerId, customer)),
    budgetChapters: tx.select().from(budgetChapters).where(inArray(budgetChapters.revisionId, revisions)),
    budgetLines: tx
      .select()
      .from(budgetLines)
      .where(inArray(budgetLines.chapterId, tx.select({ id: budgetChapters.id }).from(budgetChapters).where(inArray(budgetChapters.revisionId, revisions)))),
    budgetRevisionChanges: tx.select().from(budgetRevisionChanges).where(inArray(budgetRevisionChanges.revisionId, revisions)),
    budgetApprovals: tx.select().from(budgetApprovals).where(own(budgetApprovals)),
    budgetGenerations: tx.select().from(budgetGenerations).where(own(budgetGenerations)),
    aiUsage: tx.select().from(aiUsage).where(own(aiUsage)),
    obraHitoChapters: tx.select().from(obraHitoChapters).where(own(obraHitoChapters)),
    obraHitoChecks: tx.select().from(obraHitoChecks).where(inArray(obraHitoChecks.hitoId, hitos)),
    obraHitoPhotos: tx.select().from(obraHitoPhotos).where(inArray(obraHitoPhotos.hitoId, hitos)),
    obraInvoiceRequests: tx.select().from(obraInvoiceRequests).where(own(obraInvoiceRequests)),
    obraChapterProgress: tx.select().from(obraChapterProgress).where(own(obraChapterProgress)),
    obraProgressEvents: tx.select().from(obraProgressEvents).where(own(obraProgressEvents)),
    planningVersions: tx.select().from(planningVersions).where(own(planningVersions)),
    planningItems: tx
      .select()
      .from(planningItems)
      .where(inArray(planningItems.versionId, tx.select({ id: planningVersions.id }).from(planningVersions).where(own(planningVersions)))),
    purchaseOrderLines: tx.select().from(purchaseOrderLines).where(inArray(purchaseOrderLines.orderId, orders)),
    purchaseOrderMilestones: tx.select().from(purchaseOrderMilestones).where(inArray(purchaseOrderMilestones.orderId, orders)),
    purchaseOrderAmendments: tx.select().from(purchaseOrderAmendments).where(inArray(purchaseOrderAmendments.orderId, orders)),
    purchaseOrderEvents: tx.select().from(purchaseOrderEvents).where(inArray(purchaseOrderEvents.orderId, orders)),
    purchaseInvoiceLines: tx.select().from(purchaseInvoiceLines).where(inArray(purchaseInvoiceLines.invoiceId, invoices)),
    purchaseDocumentChecks: tx
      .select()
      .from(purchaseDocumentChecks)
      .where(
        or(
          inArray(purchaseDocumentChecks.orderId, orders),
          inArray(purchaseDocumentChecks.quoteFileId, tx.select({ id: supplierQuoteFiles.id }).from(supplierQuoteFiles).where(inArray(supplierQuoteFiles.quoteId, quotes))),
        ),
      ),
    purchaseRequests: tx.select().from(purchaseRequests).where(own(purchaseRequests)),
    purchaseRequestLines: tx.select().from(purchaseRequestLines).where(inArray(purchaseRequestLines.requestId, requests)),
    purchaseRequestEvents: tx.select().from(purchaseRequestEvents).where(inArray(purchaseRequestEvents.requestId, requests)),
    supplierOfferLines: tx
      .select()
      .from(supplierOfferLines)
      .where(inArray(supplierOfferLines.offerId, tx.select({ id: supplierOffers.id }).from(supplierOffers).where(own(supplierOffers)))),
    supplierQuoteEvents: tx.select().from(supplierQuoteEvents).where(inArray(supplierQuoteEvents.quoteId, quotes)),
    warrantyClaimEvents: tx.select().from(warrantyClaimEvents).where(inArray(warrantyClaimEvents.claimId, claims)),
  });
}

/** Everything of the project, and the people its rows name (their name and email only). */
export async function loadProjectRecords(tx: Tx, tenantId: string, projectId: string) {
  const [files, others] = await Promise.all([loadFileRecords(tx, tenantId, projectId), loadOtherRecords(tx, tenantId, projectId)]);
  // The AI looks for the same file across the company: what it found in another obra stays out of this one's download.
  const purchaseDocumentChecks = others.purchaseDocumentChecks.map((check) => ({
    ...check,
    findings: (check.findings as DocumentFinding[]).map(({ duplicate, ...finding }) => (duplicate?.projectId === projectId ? { ...finding, duplicate } : finding)),
  }));
  const records = { ...others, purchaseDocumentChecks, ...files };
  const people = new Set<string>();
  for (const row of Object.values(records).flat() as Record<string, unknown>[]) {
    for (const [column, value] of Object.entries(row)) {
      if (/(ById|[uU]serId)$/.test(column) && typeof value === "string") people.add(value);
    }
  }
  return {
    ...records,
    users: await tx
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(and(eq(users.tenantId, tenantId), inArray(users.id, [...people]))),
  };
}
export type ProjectRecords = Awaited<ReturnType<typeof loadProjectRecords>>;

/** Whether anything of the project was deleted, with a file or without. */
export const hasDeleted = (records: FileRecords) => Object.values(records).some((rows) => rows.some((row) => "deletedAt" in row && row.deletedAt !== null));

/** What goes with a deleted row: the rows of `table` whose `column` names one of `parent` that is gone. In order: parents first. */
export const FOLLOWS: [table: string, column: string, parent: string][] = [
  ["obraHitoPhotos", "photoId", "projectPhotos"],
  ["purchaseOrderDocumentVersions", "documentId", "purchaseOrderDocuments"],
  ["purchaseInvoiceLines", "invoiceId", "purchaseInvoices"],
  ["purchaseInvoiceFiles", "invoiceId", "purchaseInvoices"],
  ["purchasePayments", "invoiceId", "purchaseInvoices"],
  ["purchaseDocumentChecks", "documentVersionId", "purchaseOrderDocumentVersions"],
  ["purchaseDocumentChecks", "invoiceFileId", "purchaseInvoiceFiles"],
  ["purchaseDocumentChecks", "paymentId", "purchasePayments"],
];

/** The rows of a table that `withoutDeleted` may drop, whatever else is loaded. */
type Rows = Record<string, Record<string, unknown>[] | undefined>;

/**
 * The records as the portal shows them: without the deleted rows, nor what
 * hangs from one (a deleted invoice's files and payments, the papers of a
 * company taken off the obra).
 */
export function withoutDeleted<T extends FileRecords>(records: T): T {
  const kept: Rows = { ...(records as unknown as Rows) };
  const keep = (table: string, test: (row: Record<string, unknown>) => boolean) => {
    if (kept[table]) kept[table] = kept[table].filter(test);
  };
  for (const table of Object.keys(kept)) keep(table, (row) => !row.deletedAt);

  const follow = (table: string, column: string, parent: string) => {
    const ids = new Set(kept[parent]?.map((row) => row.id));
    keep(table, (row) => row[column] === null || ids.has(row[column]));
  };
  for (const [table, column, parent] of FOLLOWS) follow(table, column, parent);

  // An order from before it had several documents still names its first one's file: gone with that document.
  const versions = new Set(kept.purchaseOrderDocumentVersions!.map((v) => v.pathname));
  const dropped = new Set(records.purchaseOrderDocumentVersions.map((v) => v.pathname).filter((pathname) => !versions.has(pathname)));
  kept.purchaseOrders = records.purchaseOrders.map((order) =>
    order.filePathname && dropped.has(order.filePathname) ? { ...order, filePathname: null, fileName: null, fileSizeBytes: null } : order,
  );

  const companies = (table: string) => (kept[table] ?? []).map((row) => row.subcontractorId);
  const assigned = new Set(companies("subcontractorAssignments"));
  const named = new Set([...assigned, ...["purchaseOrders", "supplierQuotes", "purchaseRequests"].flatMap(companies)]);
  keep("subcontractors", (row) => named.has(row.id));
  keep("subcontractorWorkers", (row) => assigned.has(row.subcontractorId));
  keep("subcontractorDocuments", (row) => assigned.has(row.subcontractorId));
  follow("subcontractorDocumentVersions", "documentId", "subcontractorDocuments");
  return kept as unknown as T;
}
