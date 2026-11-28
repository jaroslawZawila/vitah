import { remittancesService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// GET /api/v1/purchases/remittances/:remittanceId → RemittanceDetail: its transfers and what the bank did with each.

type Params = { params: Promise<{ remittanceId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { remittanceId } = await params;
  return withContext(request, (ctx) => remittancesService.getRemittance(ctx, remittanceId));
}
