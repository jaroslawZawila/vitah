// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

import type { PageQuery, Paging } from "../paging";
import type { PurchaseKind, PurchaseStatus } from "./purchasing";

// ─── Compras as one flow (CV-02) ─────────────────────────────────────────────
// Every purchase of an obra is one row at its stage: a request for an offer
// (Solicitada) → offers received for it (Oferta recibida) → an offer approved,
// its order pending (Pedido en tramitación) → the order placed and onward
// (Pedido, with the order's own status); or cancelled. An order made by hand,
// without a request, starts at the order's stage. Web-only, staff-only.
// ─────────────────────────────────────────────────────────────────────────────

export const PURCHASE_FLOW_STAGES = ["requested", "offer_received", "order_pending", "ordered", "cancelled"] as const;
export type PurchaseFlowStage = (typeof PURCHASE_FLOW_STAGES)[number];

/** One purchase in the flow: a request for an offer still before its order, or an order. */
export type PurchaseFlowRow = {
  /** What the row opens: the request's page or the order's. */
  source: "quote" | "order";
  /** The request's id, or the order's. */
  id: string;
  projectId: string;
  projectRef: string;
  stage: PurchaseFlowStage;
  kind: PurchaseKind;
  subcontractorId: string;
  supplierName: string;
  /** A request: "EST · Estructura LSF"; an order: its description. */
  subject: string;
  /** The request it comes from (an order made from an approved offer too). */
  quoteId: string | null;
  /** The approved offer an order comes from ("EST-PRV025-003"). */
  offerCode: string | null;
  /** An order's number (PED-007) and status; its id is `id`. */
  orderNumber: number | null;
  orderStatus: PurchaseStatus | null;
  /** A request: its offers received and still to decide. */
  offers: number;
  /** Without VAT: an order's lines, or a request's latest offer waiting; null while there is none. */
  amountCents: number | null;
  /** The day the offer was asked for (an order from an offer too). */
  requestedOn: string | null;
  /** The day it reached its stage: asked, the latest offer received, the order made or placed. */
  stageOn: string;
  /** A material order placed and not delivered, days past its expected day. */
  lateDays: number | null;
};

/** GET /api/v1/purchases/flow: what narrows the list, as a URL carries it. */
export type PurchaseFlowQuery = PageQuery & {
  /** One of PURCHASE_FLOW_STAGES; all by default. */
  stage?: unknown;
  projectId?: unknown;
  supplierId?: unknown;
  /** material | subcontract */
  kind?: unknown;
  /** "1": only the material orders late to deliver. */
  late?: unknown;
  /** Text in the obra, supplier, subject, offer code or order number (PED-007). */
  q?: unknown;
};

/** GET /api/v1/purchases/flow → the page of rows, newest first, and the counts beside the stage filter. */
export type PurchaseFlow = {
  rows: PurchaseFlowRow[];
  paging: Paging;
  /** Each stage's rows under every filter but the stage, and all of them. */
  stageCounts: Record<"all" | PurchaseFlowStage, number>;
  /** The suppliers with a request or an order, for the filter. */
  suppliers: { id: string; name: string }[];
  /** The tenant's obras, for the filter. */
  projects: { id: string; ref: string; address: string }[];
  today: string;
};
