import { and, db, desc, eq, inArray, isNull, purchaseDocumentChecks, sql, supplierQuoteFiles, users, type SQL } from "@repo/db";
import type { DocumentFinding, PurchaseDocumentCheck } from "./contract";
import { userName } from "./obra-data";
import { inLiveProject } from "./project-client";

// Loading the AI's review of purchase documents: read by ./purchasing (an
// order's page), ./purchase-invoices (an invoice's) and ./supplier-quotes (a
// quote request's), written by ./purchase-document-checks.

export type CheckRow = typeof purchaseDocumentChecks.$inferSelect;

/** The obra of a check's file: its order's, or its quote request's (raw SQL, also inside `claim`'s statement). */
const checkProject = sql`coalesce(
  (select o.project_id from purchase_orders o where o.id = ${purchaseDocumentChecks.orderId}),
  (select q.project_id from supplier_quote_files f join supplier_quotes q on q.id = f.quote_id where f.id = ${purchaseDocumentChecks.quoteFileId}))`;

/**
 * Soft delete: a check stays with its file when a user deletes the order
 * document, the invoice or the payment it reviewed, or its obra. Such a check
 * is left out of every read, the queue and the search for the same file
 * uploaded before. A quote request's files are never deleted: only their
 * obra counts. Raw SQL, so it also goes inside `claim`'s statement.
 */
export const liveCheck = sql`(
  (${purchaseDocumentChecks.documentVersionId} is null or exists (
    select 1 from purchase_order_document_versions v join purchase_order_documents d on d.id = v.document_id
    where v.id = ${purchaseDocumentChecks.documentVersionId} and d.deleted_at is null))
  and (${purchaseDocumentChecks.invoiceFileId} is null or exists (
    select 1 from purchase_invoice_files f join purchase_invoices i on i.id = f.invoice_id
    where f.id = ${purchaseDocumentChecks.invoiceFileId} and i.deleted_at is null))
  and (${purchaseDocumentChecks.paymentId} is null or exists (
    select 1 from purchase_payments p join purchase_invoices i on i.id = p.invoice_id
    where p.id = ${purchaseDocumentChecks.paymentId} and p.deleted_at is null and i.deleted_at is null))
  and ${inLiveProject(checkProject)}
)`;

export const subjectOf = (row: Pick<CheckRow, "documentVersionId" | "invoiceFileId" | "quoteFileId">): PurchaseDocumentCheck["subject"] =>
  row.documentVersionId ? "order_document" : row.invoiceFileId ? "invoice_file" : row.quoteFileId ? "quote_file" : "payment_proof";

/** The tenant's checks matching `where` (those of deleted records aside), newest first. */
export async function loadChecks(tenantId: string, where: SQL): Promise<PurchaseDocumentCheck[]> {
  const rows = await db
    .select({ check: purchaseDocumentChecks, dismissedBy: userName })
    .from(purchaseDocumentChecks)
    .leftJoin(users, eq(users.id, purchaseDocumentChecks.dismissedById))
    .where(and(eq(purchaseDocumentChecks.tenantId, tenantId), liveCheck, where))
    .orderBy(desc(purchaseDocumentChecks.createdAt));
  return rows.map(({ check: c, dismissedBy }) => ({
    id: c.id,
    subject: subjectOf(c),
    label: c.label,
    status: c.status,
    findings: c.findings as DocumentFinding[],
    reason: c.reason === "ai_limit" || c.reason === "unsupported" ? c.reason : null,
    checkedAt: c.checkedAt?.toISOString() ?? null,
    dismissedAt: c.dismissedAt?.toISOString() ?? null,
    dismissedBy: c.dismissedAt ? dismissedBy : null,
  }));
}

/** The reviews of a quote request's folder: its own files' and its offers'. */
export const loadQuoteChecks = (tenantId: string, quoteId: string) =>
  loadChecks(
    tenantId,
    inArray(
      purchaseDocumentChecks.quoteFileId,
      db.select({ id: supplierQuoteFiles.id }).from(supplierQuoteFiles).where(eq(supplierQuoteFiles.quoteId, quoteId)),
    ),
  );

/**
 * Each offer's warnings on its files not yet marked as seen (offers without any aside). The offers are the caller's,
 * already of live obras; a quote file is never deleted, so its check is as live as its offer.
 */
export async function offerWarnings(tenantId: string, offerIds: string[]): Promise<Map<string, number>> {
  if (offerIds.length === 0) return new Map();
  const rows = await db
    .select({
      offerId: supplierQuoteFiles.offerId,
      warnings: sql<number>`sum(jsonb_array_length(${purchaseDocumentChecks.findings}))`.mapWith(Number),
    })
    .from(supplierQuoteFiles)
    .innerJoin(purchaseDocumentChecks, eq(purchaseDocumentChecks.quoteFileId, supplierQuoteFiles.id))
    .where(
      and(
        eq(supplierQuoteFiles.tenantId, tenantId),
        inArray(supplierQuoteFiles.offerId, offerIds),
        isNull(purchaseDocumentChecks.dismissedAt),
      ),
    )
    .groupBy(supplierQuoteFiles.offerId);
  return new Map(rows.flatMap((r) => (r.offerId && r.warnings > 0 ? [[r.offerId, r.warnings] as const] : [])));
}
