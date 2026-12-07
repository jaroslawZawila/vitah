// Where the Compras pages live (project tab, its list, an order, its form, its PDF, a quote request).

import type { DocumentFinding } from "@repo/core/contract";

export const purchasesHref = (projectId: string) => `/dashboard/projects/${projectId}/compras`;

/** The project's Compras as one list, each purchase at its stage (the tab opens on its budget lines). */
export const flowViewHref = (projectId: string) => `${purchasesHref(projectId)}?vista=compras`;

export const orderHref = (projectId: string, orderId: string) => `${purchasesHref(projectId)}/${orderId}`;

/** The new-order form, optionally on one chapter's lines. */
export const newOrderHref = (projectId: string, chapterCode?: string) =>
  `${purchasesHref(projectId)}/nuevo${chapterCode ? `?capitulo=${encodeURIComponent(chapterCode)}` : ""}`;

export const editOrderHref = (projectId: string, orderId: string) => `${orderHref(projectId, orderId)}/editar`;

/** The form that records a placed order's modificado. */
export const amendOrderHref = (projectId: string, orderId: string) => `${orderHref(projectId, orderId)}/modificado`;

/** One of the order's documents (its current version, or `versionId`), served by /api/v1 with the session. */
export const orderDocumentUrl = (orderId: string, documentId: string, versionId?: string) =>
  `/api/v1/purchases/${orderId}/documents/${documentId}${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ""}`;

/** The company-wide list (rail › Red › Compras): every purchase of every obra, each at its stage. */
export const COMPANY_PURCHASES_HREF = "/dashboard/compras";

/** The company-wide list on one obra (`?obra=`). */
export const companyFlowHref = (projectId?: string) =>
  projectId ? `${COMPANY_PURCHASES_HREF}?obra=${encodeURIComponent(projectId)}` : COMPANY_PURCHASES_HREF;

/** Compras › Facturas: the suppliers' invoices of every obra. */
export const INVOICES_HREF = `${COMPANY_PURCHASES_HREF}/facturas`;

/** Compras › Pagos: what falls due, and the payments made. */
export const PAYMENTS_HREF = `${COMPANY_PURCHASES_HREF}/pagos`;

/** Compras › Proveedores: every company as a supplier, and one's purchasing. */
export const SUPPLIERS_HREF = `${COMPANY_PURCHASES_HREF}/proveedores`;

export const supplierHref = (subcontractorId: string) => `${SUPPLIERS_HREF}/${subcontractorId}`;

export const invoiceHref = (invoiceId: string) => `${INVOICES_HREF}/${invoiceId}`;

export const editInvoiceHref = (invoiceId: string) => `${invoiceHref(invoiceId)}/editar`;

/** The invoice form: on `orderId`, and as a credit note on `rectifiesId`. */
export function newInvoiceHref({ orderId, rectifiesId }: { orderId?: string; rectifiesId?: string } = {}) {
  const query = new URLSearchParams();
  if (orderId) query.set("pedido", orderId);
  if (rectifiesId) query.set("abono", rectifiesId);
  const text = query.toString();
  return `${INVOICES_HREF}/nueva${text ? `?${text}` : ""}`;
}

/** An invoice's PDF (its current version, or `fileId`), served by /api/v1 with the session. */
export const invoiceFileUrl = (invoiceId: string, fileId?: string) =>
  `/api/v1/purchases/invoices/${invoiceId}/file${fileId ? `?fileId=${encodeURIComponent(fileId)}` : ""}`;

/** A payment's proof. */
export const paymentFileUrl = (paymentId: string) => `/api/v1/purchases/payments/${paymentId}/file`;

/** Where a request for an offer lives (its page; its old list now redirects to Compras' one list). */
export const QUOTES_HREF = `${COMPANY_PURCHASES_HREF}/ofertas`;

/** The requests for an offer of an obra: Compras' one list on it (CV-02). */
export const quotesHref = companyFlowHref;

/** The new request form, on an obra when one is given. */
export const newQuoteHref = (projectId?: string) =>
  `${QUOTES_HREF}/nueva${projectId ? `?obra=${encodeURIComponent(projectId)}` : ""}`;

export const quoteHref = (quoteId: string) => `${QUOTES_HREF}/${quoteId}`;

/** Where the other copy of a file the AI's review found twice is: its invoice, its order or its quote request. */
export const duplicateHref = (duplicate: NonNullable<DocumentFinding["duplicate"]>) =>
  "quoteId" in duplicate
    ? quoteHref(duplicate.quoteId)
    : duplicate.invoiceId
      ? invoiceHref(duplicate.invoiceId)
      : orderHref(duplicate.projectId, duplicate.orderId);

/** A file of a request's folder (a PDF or an e-mail), served by /api/v1 with the session. */
export const quoteFileUrl = (quoteId: string, fileId: string) => `/api/v1/purchases/quotes/${quoteId}/files/${fileId}`;

/** The project's received offers by chapter, for the técnico to compare and approve one (reached from the list's rows). */
export const offersViewHref = (projectId: string) => `${purchasesHref(projectId)}?vista=ofertas`;

/** Compras › Remesas: the SEPA transfer files prepared for the bank. */
export const REMITTANCES_LIST_HREF = `${COMPANY_PURCHASES_HREF}/remesas`;
