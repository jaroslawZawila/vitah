import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// GET /api/v1/purchases/quotes/:quoteId → SupplierQuoteDetail: the request, its folder, its offers (each with its AI
// `warnings` not yet seen) and history, and the AI's review of the folder's files (`checks`: answer them with POST
// /api/v1/purchases/checks/:checkId/{dismiss,recheck}).

type Params = { params: Promise<{ quoteId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { quoteId } = await params;
  return withContext(request, (ctx) => supplierQuotesService.getQuote(ctx, quoteId));
}
