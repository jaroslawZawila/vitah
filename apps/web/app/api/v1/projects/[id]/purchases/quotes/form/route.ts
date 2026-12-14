import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../../../../lib/api";

// GET /api/v1/projects/:id/purchases/quotes/form → SupplierQuoteForm: the suppliers, the budget chapters a request
// can be for (each with its subject code), the obra's budget lines and the next offer number.

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, (ctx) => supplierQuotesService.getQuoteForm(ctx, id));
}
