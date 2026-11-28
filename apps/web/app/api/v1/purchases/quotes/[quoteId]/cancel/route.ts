import { supplierQuotesService } from "@repo/core";
import { readOptionalJson, withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/quotes/:quoteId/cancel { note? } → { quoteId }: a request with no live offer is cancelled.

type Params = { params: Promise<{ quoteId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { quoteId } = await params;
  return withContext(request, async (ctx) =>
    supplierQuotesService.cancelQuote(ctx, quoteId, await readOptionalJson(request)),
  );
}
