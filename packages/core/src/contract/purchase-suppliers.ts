// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

import type { AccessReason, CompanyStatus, DocAvailability, DocState, RequirementId, SubcontractorKind } from "../subcontractor-rules";
import type { SubcontractorFields } from "./subcontractors";
import type {
  OrderInvoicing,
  OrderMilestone,
  PurchaseInvoiceDetail,
  PurchaseInvoiceListItem,
  PurchaseInvoiceState,
  PurchaseInvoicing,
  PurchasePayment,
  PurchaseProgress,
  PurchaseTerms,
  PurchaseVatKind,
} from "./purchase-invoices";
import type { LineContracting, PurchaseKind, PurchaseOrderListItem, PurchaseStatus } from "./purchasing";

// ─── Suppliers (Compras › Proveedores) ───────────────────────────────────────
// Each Subcontratas company (material suppliers too) as Compras sees it:
// what it was ordered, invoiced and paid across the obras, what is owed, and
// how its documentation stands. The company's data and CAE are written on
// its Subcontratas ficha.

/**
 * A supplier's documents (its own and each obra's adhesion: `docAvailability`) by availability. Its workers are
 * counted apart, on its page.
 */
export type SupplierDocCounts = Record<DocAvailability, number>;

/** The worst of a supplier's documentation: what its list's pill shows. */
export const worstAvailability = (counts: SupplierDocCounts): DocAvailability =>
  counts.expired > 0 ? "expired" : counts.pending > 0 ? "pending" : "available";

export type PurchaseSupplierItem = {
  id: string;
  legalName: string;
  /** Its supplier code ("PRV025"), given when the company is created; null for one from before that with no offer yet. */
  supplierCode: string | null;
  /** Its CIF/NIF in full for admins and managers, masked for viewers: what the list searches (shown masked). */
  taxId: string;
  kind: SubcontractorKind;
  suppliesOnly: boolean;
  /** CAE standing (a material supplier is always apta). */
  caeStatus: CompanyStatus;
  /** Its documents by availability; null for a material supplier (no CAE). */
  docs: SupplierDocCounts | null;
  /** Orders, cancelled ones aside, and the obras they are for. */
  orders: number;
  projects: number;
  /** Placed orders (ordered / contracted on), without VAT. */
  contractedCents: number;
  /** Invoiced and paid without VAT, net of credit notes: compared with what is contracted. */
  invoicedCents: number;
  paidCents: number;
  /** Still owed on its invoices, VAT in, retention apart: what Administration pays. */
  outstandingCents: number;
  /** Of what is owed, past due. */
  overdueCents: number;
  /** Retention held back until its guarantees end. */
  retainedCents: number;
  /** Its last order's day (placed, else created; in Spain). */
  lastOrderOn: string | null;
};

/** GET /api/v1/purchases/suppliers: every supplier, those owed first. */
export type TenantSuppliers = {
  suppliers: PurchaseSupplierItem[];
  summary: {
    /** Suppliers with orders. */
    active: number;
    contractedCents: number;
    outstandingCents: number;
    overdueCents: number;
    overdueSuppliers: number;
    retainedCents: number;
  };
  /** The user registers and edits companies (in Subcontratas): admins and managers. */
  canManage: boolean;
};

/**
 * A supplier's data as its Subcontratas ficha holds it (its name, CIF and type are `supplier`'s), and the terms its
 * orders were placed on.
 */
export type SupplierProfile = Pick<
  SubcontractorFields,
  "trades" | "address" | "postalCode" | "city" | "province" | "legalRep" | "siteContact" | "siteContactPhone" | "phone" | "email"
> & {
  /** When it was registered. */
  createdAt: string;
  /** The terms of its placed orders, each value once (an order sets its own): none before its first order. */
  terms: { paymentDays: number[]; retentionBp: number[]; vatKinds: PurchaseVatKind[] };
};

/** A payment of one of the supplier's invoices, and whether it has a proof (`/api/v1/purchases/payments/:id/file`). */
export type SupplierPaymentRef = { id: string; invoiceId: string; paidOn: string; amountCents: number; hasProof: boolean };

/** One of the supplier's placed orders, as each budget line it contracts shows it. */
export type SupplierLineOrder = {
  id: string;
  number: number;
  kind: PurchaseKind;
  status: PurchaseStatus;
  description: string;
  /** The whole order's payment schedule: a milestone is the contract's, not the line's (its amounts count once). */
  milestones: OrderMilestone[];
  /** Its invoices (credit notes included), oldest first; base without VAT. */
  invoices: { id: string; number: string; state: PurchaseInvoiceState; issuedOn: string; baseCents: number }[];
  payments: SupplierPaymentRef[];
  /** Its documents (the order, the signed contract…), each with its current version. */
  documents: { id: string; title: string; versionId: string | null; versions: number }[];
};

/**
 * A budget line the supplier has a placed order for. Cost, contracting and deviation are the line's (other
 * suppliers' orders on it included: `othersCents`); contracted, invoicing and progress are this supplier's.
 */
export type SupplierContractLine = PurchaseInvoicing & {
  lineageId: string;
  chapterCode: string;
  /** The budget line now; null when the accepted budget no longer has it. */
  code: string | null;
  description: string | null;
  costCents: number | null;
  /** This supplier's placed orders on the line, without VAT. */
  contractedCents: number;
  /** What other suppliers' placed orders contract of it. */
  othersCents: number;
  contracting: LineContracting;
  /** The line's, only once it is closed: all its contracted − its cost (an overrun is positive, a saving negative). */
  deviationCents: number | null;
  deviationBp: number | null;
  /** The line's cost not contracted yet while it is open. */
  uncontractedCents: number;
  /** This supplier's on the line: contracted, invoiced or paid (never to_contract: its order is placed). */
  progress: Exclude<PurchaseProgress, "to_contract">;
  overdue: boolean;
  orders: SupplierLineOrder[];
};

/** The budget lines the supplier contracts on one obra, by chapter and code. */
export type SupplierObraContracts = {
  projectId: string;
  projectRef: string;
  projectAddress: string;
  clientName: string | null;
  lines: SupplierContractLine[];
};

/** One of the supplier's own documents (`projectId` null) or one of an obra (its adhesion to the obra's PSS). */
export type SupplierDocRow = {
  requirementId: RequirementId;
  /** Null while nothing was ever asked or uploaded. */
  documentId: string | null;
  projectId: string | null;
  projectRef: string | null;
  state: DocState;
  availability: DocAvailability;
  expiresAt: string | null;
  daysLeft: number | null;
  /** Its current version, to open (`/api/v1/subcontractors/:id/versions/:versionId`), and how many it has had. */
  versionId: string | null;
  versions: number;
};

export type SupplierWorkerRow = {
  id: string;
  name: string;
  idDocumentMasked: string;
  category: string | null;
  trade: string | null;
  /** Their own documents (`workerAvailability`: uploaded counts as filed; the company's documents are its own rows). */
  availability: DocAvailability;
  /** Their own documents that are available. */
  docsAvailable: number;
  /** What is missing or expired. */
  reasons: AccessReason[];
};

/** A supplier's CAE documentation: one library, linked to each obra it works on (never copied). */
export type SupplierDocumentation = {
  /** The obras the company is assigned to: its own documents and its workers count on each. */
  obras: { projectId: string; projectRef: string; projectAddress: string }[];
  /** Its mandatory documents, its optional ones that were ever asked or uploaded, then each obra's adhesion. */
  documents: SupplierDocRow[];
  workers: SupplierWorkerRow[];
};

/** GET /api/v1/purchases/suppliers/:subcontractorId: one supplier's data, contracts, documentation, invoices and payments. */
export type SupplierPurchasing = {
  supplier: PurchaseSupplierItem;
  profile: SupplierProfile;
  orders: PurchaseOrderListItem[];
  /** Its placed orders by obra and budget line (pending and cancelled ones aside), the newest obra first. */
  contracts: SupplierObraContracts[];
  /**
   * The deviation of the closed lines contracted to it alone (a line shared with another supplier is nobody's to
   * answer for): contracted − cost over them, and as bp of their cost; nulls with none.
   */
  deviation: { closedLines: number; deviationCents: number | null; deviationBp: number | null };
  /** Null for a material supplier (no CAE). */
  documentation: SupplierDocumentation | null;
  /** Owed first, as Compras › Facturas. */
  invoices: PurchaseInvoiceListItem[];
  /** Newest first. */
  payments: PurchasePayment[];
  /** The user edits the company and its documents (in Subcontratas): admins and managers. */
  canManage: boolean;
  today: string;
};

/** GET /api/v1/purchases/counts: Compras' sections in the rail. */
export type PurchasingCounts = {
  /** Requests waiting for approval. @deprecated: the old internal requests left the rail (CV-07); kept for API clients. */
  requests: number;
  orders: number;
  invoices: number;
  payments: number;
  /** Companies in Subcontratas: every one can be a supplier. */
  suppliers: number;
  /** Invoices overdue or due within `DUE_SOON_DAYS`: the rail's badge. */
  dueAttention: number;
};

/** GET /api/v1/purchases/invoices/form: what a new (or edited) invoice picks from. */
export type PurchaseInvoiceForm = {
  /** Orders that can be invoiced: placed, not cancelled. */
  orders: {
    id: string;
    number: number;
    projectId: string;
    projectRef: string;
    description: string;
    subcontractorId: string;
    supplierName: string;
    amountCents: number;
    invoicedCents: number;
  }[];
  /** With `?orderId=` (or editing): that order's details. */
  order: {
    id: string;
    kind: PurchaseKind;
    supplierKind: SubcontractorKind;
    amountCents: number;
    terms: PurchaseTerms;
    milestones: OrderMilestone[];
    lines: { lineageId: string; chapterCode: string; code: string | null; description: string | null; amountCents: number; invoicedCents: number }[];
    /** Its invoices a credit note may rectify. */
    invoices: PurchaseInvoiceListItem[];
    invoicing: OrderInvoicing;
  } | null;
  /** With `?invoiceId=`: that invoice as it stands, to edit. */
  editing: PurchaseInvoiceDetail | null;
  today: string;
};
