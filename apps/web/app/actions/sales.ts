"use server";

// Thin portal adapters over @repo/core's company-wide sales views (packages/core/src/sales.ts): Ventas.

import { salesService } from "@repo/core";
import { read } from "./run";

/** Every obra's hitos met and not invoiced yet. */
export async function getInvoiceableHitos() {
  const result = await read((ctx) => salesService.listInvoiceableHitos(ctx));
  return result?.data ?? null;
}
