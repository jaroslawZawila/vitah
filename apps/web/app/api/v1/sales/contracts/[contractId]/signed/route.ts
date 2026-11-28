import { contractsService } from "@repo/core";
import { readJson, withContext } from "../../../../../../../lib/api";

// POST /api/v1/sales/contracts/:contractId/signed { companySigned: true, clientSigned: true } → { contractId }: both
// signatures checked on the signed copy; the contract is «Firmado».

type Params = { params: Promise<{ contractId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { contractId } = await params;
  return withContext(request, async (ctx) => contractsService.confirmSigned(ctx, contractId, await readJson(request)));
}
