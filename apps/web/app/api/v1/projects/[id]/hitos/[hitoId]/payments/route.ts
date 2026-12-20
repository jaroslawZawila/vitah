import { hitosService } from "@repo/core";
import { readWithFile, withContext } from "../../../../../../../../lib/api";

// POST /api/v1/projects/:id/hitos/:hitoId/payments { paidOn, amountCents?, note? } as JSON, or multipart with those
// fields as JSON in `data` and the proof (PDF or image, ≤ 4 MB) in `file` → { hitoId, paymentId }: one collection
// more (Administración and the técnico's roles). The amount is with VAT; missing, what is still to collect; past it,
// 409 `exceeds_amount`. The hito is «Pago realizado» once its payments reach its price with VAT. The hito's payments
// are in GET …/hitos/:hitoId (`payments`). The old single payment is PUT/DELETE …/payment.

type Params = { params: Promise<{ id: string; hitoId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { id, hitoId } = await params;
  return withContext(
    request,
    async (ctx) =>
      hitosService.addPayment(ctx, id, hitoId, await readWithFile(request)),
    201,
  );
}
