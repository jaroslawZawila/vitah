import { remittancesService } from "@repo/core";
import { readJson, withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/invoices/:invoiceId/review { decision: approve | incident | reopen, note? } →
// { invoiceId, approvalStatus }: the invoice's review, apart from its payment.

type Params = { params: Promise<{ invoiceId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { invoiceId } = await params;
  return withContext(request, async (ctx) => remittancesService.reviewInvoice(ctx, invoiceId, await readJson(request)));
}
