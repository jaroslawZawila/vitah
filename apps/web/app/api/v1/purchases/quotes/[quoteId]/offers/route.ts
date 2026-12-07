import { supplierQuotesService } from "@repo/core";
import { readWithFiles, withContext } from "../../../../../../../lib/api";
import { reviewed } from "../../../../../../../lib/review-documents";

// POST /api/v1/purchases/quotes/:quoteId/offers { receivedOn, lines: [{ lineageId, amountCents }], notes? } as JSON,
// or multipart with those as JSON in `data` and the offer's files in `files` → { offerId, code }: an offer received,
// coded SUBJECT-PRVnnn-NNN. Sent again with the same `Idempotency-Key` header (or `idempotencyKey`) it is one offer.

type Params = { params: Promise<{ quoteId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { quoteId } = await params;
  return withContext(
    request,
    async (ctx) => {
      const { fields, files } = await readWithFiles(request);
      return reviewed(ctx, await supplierQuotesService.registerOffer(ctx, quoteId, fields, files));
    },
    201,
  );
}
