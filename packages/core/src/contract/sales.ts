// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

import type { InvoiceRequestSource } from "./obra";

// ─── Ventas (Administración's company-wide sales views) ──────────────────────
// What every obra's hitos ask of Administración. A hito goes on the list to invoice when the técnico marks it «Hito
// alcanzado y facturar» on the project's Ventas tab (or its contract is signed, for one invoiced at signing; before
// 2026-12-20, when its last chapter finished), once, and waits there until its invoice is registered on the hito's
// page. The técnico may put it back to «Pendiente» before that: it leaves the list and the correction shows here
// until Administración marks it seen.

/** A hito on the list to invoice, with what its request said. */
export type InvoiceableHito = {
  /** The request's id. */
  requestId: string;
  hitoId: string;
  projectId: string;
  projectRef: string;
  address: string;
  code: string;
  name: string;
  /** The hito's price without VAT when it was asked for. */
  amountCents: number;
  clientName: string | null;
  source: InvoiceRequestSource;
  requestedBy: string | null;
  /** When it went on the list. */
  reachedAt: string;
};

/** A hito the técnico took off the list (back to «Pendiente») that Administración hasn't marked seen yet. */
export type WithdrawnInvoiceRequest = InvoiceableHito & {
  withdrawnAt: string;
  withdrawnBy: string | null;
};

/**
 * GET /api/v1/sales/invoiceable: every obra's hitos to invoice, the oldest first, and the corrections not seen
 * (`withdrawn`, the newest first; absent from servers before 2026-12-20).
 */
export type InvoiceableHitos = { hitos: InvoiceableHito[]; withdrawn: WithdrawnInvoiceRequest[] };

/** What the rail's Ventas badge counts: hitos to invoice and corrections not seen. */
export type SalesCounts = { toInvoice: number; withdrawn: number };
