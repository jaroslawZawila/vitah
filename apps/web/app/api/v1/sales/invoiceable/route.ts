import { salesService } from "@repo/core";
import { withContext } from "../../../../../lib/api";

// GET /api/v1/sales/invoiceable → InvoiceableHitos: every obra's hitos met (their last chapter finished) and not
// invoiced yet, the oldest first. The invoice is registered on the hito (POST …/projects/:id/hitos/:hitoId/files/invoice).

export async function GET(request: Request) {
  return withContext(request, (ctx) => salesService.listInvoiceableHitos(ctx));
}
