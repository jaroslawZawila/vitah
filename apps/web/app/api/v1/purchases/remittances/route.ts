import { remittancesService } from "@repo/core";
import { readCreate, withContext } from "../../../../../lib/api";

// ─── /api/v1/purchases/remittances ────────────────────────────────────────────
// GET → RemittanceList: the SEPA remittances, newest first
// POST { invoiceIds, requestedOn, debtorName, debtorIban } → { remittanceId, number }: the file of those approved
//   invoices' transfers. Preparing it pays nothing.
// ─────────────────────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  return withContext(request, (ctx) => remittancesService.listRemittances(ctx));
}

export async function POST(request: Request) {
  return withContext(request, async (ctx) => remittancesService.createRemittance(ctx, await readCreate(request)), 201);
}
