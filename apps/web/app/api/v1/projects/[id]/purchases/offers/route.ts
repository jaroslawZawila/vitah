import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../../../lib/api";

// GET /api/v1/projects/:id/purchases/offers → ProjectOffers: the obra's offers (cancelled ones aside), with their
// lines, for the técnico to approve one (POST /api/v1/purchases/offers/:offerId/approve).

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, (ctx) => supplierQuotesService.listProjectOffers(ctx, id));
}
