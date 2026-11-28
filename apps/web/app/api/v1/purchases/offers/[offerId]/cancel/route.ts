import { supplierQuotesService } from "@repo/core";
import { readOptionalJson, withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/offers/:offerId/cancel { note? } → { offerId }: an offer not approved is cancelled; its code
// is never given again.

type Params = { params: Promise<{ offerId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { offerId } = await params;
  return withContext(request, async (ctx) =>
    supplierQuotesService.cancelOffer(ctx, offerId, await readOptionalJson(request)),
  );
}
