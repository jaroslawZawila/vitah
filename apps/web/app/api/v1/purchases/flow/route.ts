import { purchaseFlowService } from "@repo/core";
import { queryOf, withContext } from "../../../../../lib/api";

// GET /api/v1/purchases/flow → PurchaseFlow: Compras as one list (CV-02), each
// purchase one row at its stage (requested · offer_received · order_pending ·
// ordered · cancelled), the most recent stage first, with the counts by stage
// under the other filters. Staff only.
//   ?page (from 1), ?limit (50 by default, 200 at most): one page, located by
//     `paging`. Without either: all of them, up to 5,000 (`paging.truncated`)
//   ?stage, ?projectId, ?supplierId, ?kind (material | subcontract), ?late=1
//     (material orders late to deliver), ?q (text) narrow the list
// 400 `invalid_input` for a stage or kind it doesn't know, `invalid_page` for a page or limit that isn't one.

export async function GET(request: Request) {
  return withContext(request, (ctx) => purchaseFlowService.listPurchaseFlow(ctx, queryOf(request)));
}
