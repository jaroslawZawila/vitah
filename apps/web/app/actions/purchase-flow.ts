"use server";

// Thin portal adapters over @repo/core's purchase flow (packages/core/src/purchase-flow.ts):
// Compras' one list, every obra's (the rail) or one obra's (its Compras tab, `?vista=compras`).

import {
  canAdminister,
  canDecideTechnically,
  purchaseFlowService as svc,
  purchasingService,
  supplierQuotesService,
  type PurchaseFlowQuery,
} from "@repo/core";
import { read } from "./run";

/**
 * The page and filters of `query`, and what the caller may start from the list: a request for an offer
 * (Administración, admins), an order by hand (admins, managers) and approving an offer (admins, managers).
 */
export async function getPurchaseFlow(query: PurchaseFlowQuery = {}) {
  const result = await read((ctx) => svc.listPurchaseFlow(ctx, query));
  return (
    result && {
      flow: result.data,
      canQuote: canAdminister(result.role),
      canOrder: result.canManage,
      canApprove: canDecideTechnically(result.role),
    }
  );
}

/** Every row `filters` keep, however many (never a page of them), for the CSV export; [] when they can't be read. */
export async function exportPurchaseFlow(filters: Omit<PurchaseFlowQuery, "page" | "limit"> = {}) {
  return (await read((ctx) => svc.listAllPurchaseFlow(ctx, filters)))?.data ?? [];
}

/** What a new request for an offer picks its supplier from, and whether the caller may ask (Administración, admins). */
export async function getNewQuoteForm() {
  const result = await read((ctx) => supplierQuotesService.listQuoteSuppliers(ctx));
  return result && { suppliers: result.data, canQuote: canAdminister(result.role) };
}

/** The company's purchasing figures (this year, open, pending, late), whatever the list's filters; null when they can't be read. */
export async function getPurchaseSummary() {
  return (await read((ctx) => purchasingService.purchaseSummary(ctx)))?.data ?? null;
}
