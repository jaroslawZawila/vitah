import { salesService } from "@repo/core";
import { withContext } from "../../../../../lib/api";

// GET /api/v1/sales/counts → SalesCounts { toInvoice, withdrawn }: the rail's Ventas badge.

export async function GET(request: Request) {
  return withContext(request, (ctx) => salesService.salesCounts(ctx));
}
