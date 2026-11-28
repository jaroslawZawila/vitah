import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// GET /api/v1/purchases/quotes/:quoteId → SupplierQuoteDetail: the request, its folder, its offers and history.

type Params = { params: Promise<{ quoteId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { quoteId } = await params;
  return withContext(request, (ctx) => supplierQuotesService.getQuote(ctx, quoteId));
}
