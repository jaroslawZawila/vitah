import { hitosService } from "@repo/core";
import { withContext } from "../../../../../../../../../lib/api";

// DELETE /api/v1/projects/:id/hitos/:hitoId/payments/:paymentId → { hitoId }: cancels a payment (its row and proof
// stay, with when and who); cancelled already, nothing.

type Params = {
  params: Promise<{ id: string; hitoId: string; paymentId: string }>;
};

export async function DELETE(request: Request, { params }: Params) {
  const { id, hitoId, paymentId } = await params;
  return withContext(request, (ctx) =>
    hitosService.cancelHitoPayment(ctx, id, hitoId, paymentId),
  );
}
