// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

// ─── Ventas (Administración's company-wide sales views) ──────────────────────
// What every obra's hitos ask of Administración. A hito is «Hito cumplido» when the técnico finished its last
// chapter (Control de obra › Avance): that left one notice for Administración (an invoice request, never two), and
// it waits here until its invoice is registered on the hito's page.

/** A hito met and not invoiced yet, with what its notice said. */
export type InvoiceableHito = {
  hitoId: string;
  projectId: string;
  projectRef: string;
  address: string;
  code: string;
  name: string;
  /** The hito's price without VAT when it was met. */
  amountCents: number;
  clientName: string | null;
  /** When finishing its last chapter met it. */
  reachedAt: string;
};

/** GET /api/v1/sales/invoiceable: every obra's hitos met and not invoiced, the oldest first. */
export type InvoiceableHitos = { hitos: InvoiceableHito[] };
