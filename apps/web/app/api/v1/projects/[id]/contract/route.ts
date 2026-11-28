import { contractsService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// POST /api/v1/projects/:id/contract → { contractId }: «Generar contrato» from the obra's accepted revision
// (`not_accepted` without one), with its first Word. Asked again for the same revision, the same contract.

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, (ctx) => contractsService.generateContract(ctx, id), 201);
}
