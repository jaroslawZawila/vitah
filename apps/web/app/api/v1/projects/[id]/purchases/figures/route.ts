import { purchasingService } from "@repo/core";
import { withContext } from "../../../../../../../lib/api";

// GET /api/v1/projects/:id/purchases/figures → ProjectPurchaseFigures: the obra's
// purchasing totals without VAT (contracted against the budget's cost, the
// deviation, invoiced, paid, owed) and its invoices past due or due soon. The
// `summary` and `dueAlerts` of …/purchases/lines, without building the lines.

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, (ctx) => purchasingService.getProjectPurchaseFigures(ctx, id));
}
