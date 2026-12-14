// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

import type { PurchaseDocumentCheck } from "./purchase-checks";
import type { PurchaseKind, PurchaseOrderEvent, PurchaseStatus } from "./purchasing";

// ─── Quote requests and received offers (Compras › Solicitudes de oferta) ───
// Administración asks one registered supplier for an offer on a subject of an
// obra, keeps the PDFs and e-mails in the request's folder, and registers the
// offers received: each coded SUBJECT-PRVnnn-NNN (NNN numbered per obra, never
// reused) and split across the obra's budget lines. The técnico (admins and
// managers) approves one in Proyectos › Compras, which makes its order (pending:
// «Pedido en tramitación»); approving one never rejects the others. Web-only,
// staff-only.

export const SUPPLIER_QUOTE_STATUSES = ["pending", "offer_received", "cancelled"] as const;
export type SupplierQuoteStatus = (typeof SUPPLIER_QUOTE_STATUSES)[number];
export const SUPPLIER_OFFER_STATUSES = ["received", "approved", "cancelled"] as const;
export type SupplierOfferStatus = (typeof SUPPLIER_OFFER_STATUSES)[number];
export const SUPPLIER_QUOTE_FILE_KINDS = ["pdf", "email"] as const;
export type SupplierQuoteFileKind = (typeof SUPPLIER_QUOTE_FILE_KINDS)[number];

/** A subject's code: 2 to 8 capital letters or digits (EST, CIM, ENV2). */
export const SUBJECT_CODE_PATTERN = /^[A-Z0-9]{2,8}$/;
/**
 * A request asks for the work of one budget chapter, and its subject's code is that chapter's (no longer typed):
 * the first part of its offers' codes. Chapter 20, the contingency reserve, is never asked for; an option of the
 * obra's contract is asked for under its own code ("OP1").
 */
const CHAPTER_SUBJECT_CODES = new Map([
  ["01", "MOV"],
  ["02", "CIM"],
  ["03", "EST"],
  ["04", "ALB"],
  ["05", "CUB"],
  ["06", "ENV"],
  ["07", "REV"],
  ["08", "SOL"],
  ["09", "URB"],
  ["10", "CAR"],
  ["11", "FON"],
  ["12", "CLI"],
  ["13", "ELE"],
  ["14", "TEL"],
  ["15", "PCI"],
  ["16", "PIN"],
  ["17", "CAL"],
  ["18", "SYS"],
  ["19", "RES"],
]);
/** "03" → "EST"; undefined for any other chapter (the reserve, an option). */
export const subjectCodeOfChapter = (chapterCode: string) => CHAPTER_SUBJECT_CODES.get(chapterCode);
/** "PRV025". */
export const supplierCode = (number: number) => `PRV${String(number).padStart(3, "0")}`;

/** The code of a company's supplier number; null while it has none (one from before every company was numbered). */
export const supplierCodeOf = (number: number | null) => (number === null ? null : supplierCode(number));
/** "EST-PRV025-003". */
export const offerCode = (subjectCode: string, supplierNumber: number, sequence: number) =>
  `${subjectCode}-${supplierCode(supplierNumber)}-${String(sequence).padStart(3, "0")}`;

/** File types a request's folder takes: extension → stored MIME type. */
export const QUOTE_FILE_EXTENSIONS: Record<string, { kind: SupplierQuoteFileKind; contentType: string }> = {
  pdf: { kind: "pdf", contentType: "application/pdf" },
  eml: { kind: "email", contentType: "message/rfc822" },
  msg: { kind: "email", contentType: "application/vnd.ms-outlook" },
};

export type SupplierQuoteFile = {
  id: string;
  offerId: string | null;
  kind: SupplierQuoteFileKind;
  filename: string;
  sizeBytes: number;
  uploadedBy: string | null;
  uploadedAt: string;
};

export type SupplierOfferLine = {
  lineageId: string;
  chapterCode: string;
  /** The budget line now; null when the accepted budget no longer has it. */
  code: string | null;
  description: string | null;
  /** The line's cost in the accepted budget. */
  costCents: number | null;
  amountCents: number;
};

export type SupplierOffer = {
  id: string;
  quoteId: string;
  projectId: string;
  code: string;
  sequence: number;
  receivedOn: string;
  status: SupplierOfferStatus;
  /** Its lines summed, without VAT. */
  amountCents: number;
  notes: string | null;
  supplierName: string;
  subject: string;
  subjectCode: string;
  kind: PurchaseKind;
  approvedBy: string | null;
  approvedAt: string | null;
  /** The order its approval made, and where that order is. */
  order: { id: string; number: number; status: PurchaseStatus } | null;
  lines: SupplierOfferLine[];
  /** The AI's warnings on its files not yet marked as seen (they never block approving it). */
  warnings: number;
};

export type SupplierQuoteListItem = {
  id: string;
  projectId: string;
  projectRef: string;
  subjectCode: string;
  subject: string;
  kind: PurchaseKind;
  subcontractorId: string;
  supplierName: string;
  supplierCode: string | null;
  requestedOn: string;
  status: SupplierQuoteStatus;
  incompleteDocs: boolean;
  pdfs: number;
  emails: number;
  offers: {
    id: string;
    code: string;
    status: SupplierOfferStatus;
    amountCents: number;
  }[];
  createdAt: string;
};

/** GET /api/v1/purchases/quotes (`?projectId`). */
export type TenantQuotes = { quotes: SupplierQuoteListItem[] };

/** GET /api/v1/purchases/quotes/:quoteId */
export type SupplierQuoteDetail = Omit<SupplierQuoteListItem, "offers"> & {
  notes: string | null;
  createdBy: string | null;
  files: SupplierQuoteFile[];
  offers: SupplierOffer[];
  /** Shaped like an order's events. */
  events: PurchaseOrderEvent[];
  /** The AI's review of the folder's files (the request's and its offers'), newest first. */
  checks: PurchaseDocumentCheck[];
};

/** GET /api/v1/purchases/quotes/form?projectId: what the new-request and new-offer forms offer. */
export type SupplierQuoteForm = {
  project: { id: string; ref: string; address: string };
  suppliers: {
    id: string;
    name: string;
    code: string | null;
    suppliesOnly: boolean;
  }[];
  /** The chapters a request can be for (the fixed ones, then the contract's options), each with the subject code it gives. */
  chapters: { code: string; name: string; subjectCode: string }[];
  /** The obra's budget lines (chapter 20 aside), for splitting an offer. */
  lines: {
    lineageId: string;
    chapterCode: string;
    code: string;
    description: string;
    costCents: number;
    contractedCents: number;
  }[];
  /** The next offer number of this obra (NNN), as it stands now. */
  nextSequence: number;
};

/** GET /api/v1/projects/:id/purchases/offers: the obra's offers, by budget line, for the técnico. */
export type ProjectOffers = {
  offers: SupplierOffer[];
};

/** GET /api/v1/purchases/offers/approved: Administración's inbox in Pedidos, every obra. */
export type ApprovedOffers = {
  offers: (SupplierOffer & { projectRef: string })[];
};
