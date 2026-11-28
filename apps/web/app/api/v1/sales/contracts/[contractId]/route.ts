import { contractsService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// GET /api/v1/sales/contracts/:contractId → SalesContractDetail: its files, the revision's hitos, the signatures.

type Params = { params: Promise<{ contractId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { contractId } = await params;
  return withContext(request, (ctx) => contractsService.getContract(ctx, contractId));
}
