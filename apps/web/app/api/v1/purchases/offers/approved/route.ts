import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// GET /api/v1/purchases/offers/approved → ApprovedOffers: every obra's offers the técnico approved, with their order;
// those whose order is still pending first (Administración's inbox in Pedidos).

export async function GET(request: Request) {
  return withContext(request, (ctx) => supplierQuotesService.listApprovedOffers(ctx));
}
