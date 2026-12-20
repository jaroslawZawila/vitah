"use server";

// Thin portal adapters over @repo/core's company-wide sales views (packages/core/src/sales.ts): Ventas.

import { salesService } from "@repo/core";
import { mutateDashboard, read, type ObraState } from "./run";

/** Every obra's hitos to invoice, and the corrections Administración hasn't seen. */
export async function getInvoiceableHitos() {
  const result = await read((ctx) => salesService.listInvoiceableHitos(ctx));
  return result && { ...result.data, role: result.role };
}

/** The rail's Ventas badge: hitos to invoice and corrections not seen. */
export async function getSalesCounts() {
  return (await read((ctx) => salesService.salesCounts(ctx)))?.data ?? null;
}

/** Administración saw that a hito went back to «Pendiente». */
export async function markWithdrawalSeenAction(requestId: string): Promise<ObraState> {
  return mutateDashboard(null, (ctx) => salesService.markWithdrawalSeen(ctx, requestId));
}
