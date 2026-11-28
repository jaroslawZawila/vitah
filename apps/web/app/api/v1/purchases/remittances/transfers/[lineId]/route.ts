import { remittancesService } from "@repo/core";
import { readWithFile, withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/remittances/transfers/:lineId { result: executed | rejected, paidOn?, amountCents?, note? }
// (JSON, or multipart with those in `data` and the bank's proof in `file`) → { lineId, status }: what the bank did;
// executed records the invoice's payment, once only.

type Params = { params: Promise<{ lineId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { lineId } = await params;
  return withContext(request, async (ctx) =>
    remittancesService.resolveTransfer(ctx, lineId, await readWithFile(request)),
  );
}
