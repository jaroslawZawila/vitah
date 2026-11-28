import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/offers/:offerId/approve → { offerId, orderId, number }: the técnico (admins, managers)
// approves the offer; its order is made, pending. Sent again, it answers with the same order.

type Params = { params: Promise<{ offerId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { offerId } = await params;
  return withContext(request, (ctx) => supplierQuotesService.approveOffer(ctx, offerId));
}
