import { hitosService } from "@repo/core";
import {
  fileResponse,
  withContext,
} from "../../../../../../../../../../lib/api";

// GET /api/v1/projects/:id/hitos/:hitoId/payments/:paymentId/proof → the payment's proof (staff).

type Params = {
  params: Promise<{ id: string; hitoId: string; paymentId: string }>;
};

export async function GET(request: Request, { params }: Params) {
  const { id, hitoId, paymentId } = await params;
  return withContext(request, async (ctx) =>
    fileResponse(
      await hitosService.openPaymentProof(ctx, id, hitoId, paymentId),
    ),
  );
}
