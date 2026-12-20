import { salesService } from "@repo/core";
import { withContext } from "../../../../../../../lib/api";

// POST /api/v1/sales/invoiceable/:requestId/seen → { requestId }: Administración saw that a hito went back to
// «Pendiente»; the correction leaves Ventas. A request still on the list is 404.

type Params = { params: Promise<{ requestId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { requestId } = await params;
  return withContext(request, (ctx) =>
    salesService.markWithdrawalSeen(ctx, requestId),
  );
}
