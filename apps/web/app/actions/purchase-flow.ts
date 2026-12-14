"use server";

// Thin portal adapters over @repo/core's purchase flow (packages/core/src/purchase-flow.ts):
// Compras' one list, every obra's (the rail) or one obra's (its Compras tab).

import {
  canAdminister,
  canDecideTechnically,
  purchaseFlowService as svc,
  supplierQuotesService,
  type PurchaseFlowQuery,
} from "@repo/core";
import { read } from "./run";

/**
 * The page and filters of `query`, and what the caller may do from the list: ask for an offer (Administración,
 * admins) and approve one (admins, managers).
 */
export async function getPurchaseFlow(query: PurchaseFlowQuery = {}) {
  const result = await read((ctx) => svc.listPurchaseFlow(ctx, query));
  return (
    result && {
      flow: result.data,
      canQuote: canAdminister(result.role),
      canApprove: canDecideTechnically(result.role),
    }
  );
}

/** Every row `filters` keep, however many (never a page of them), for the CSV export; [] when they can't be read. */
export async function exportPurchaseFlow(filters: Omit<PurchaseFlowQuery, "page" | "limit"> = {}) {
  return (await read((ctx) => svc.listAllPurchaseFlow(ctx, filters)))?.data ?? [];
}

/**
 * What a new request for an offer picks from: its supplier and the budget chapter it is for (as `projectId`'s
 * contract names them, with its options); and whether the caller may ask (Administración, admins).
 */
export async function getNewQuoteForm(projectId?: string) {
  const result = await read((ctx) => supplierQuotesService.getNewQuoteChoices(ctx, projectId));
  return result && { ...result.data, canQuote: canAdminister(result.role) };
}
