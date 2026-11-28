import { contractsService } from "@repo/core";
import { fileResponse, withContext } from "../../../../../../../../lib/api";

// GET /api/v1/sales/contracts/:contractId/files/:fileId → the file (a Word version, the signed copy or an annex).

type Params = { params: Promise<{ contractId: string; fileId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { contractId, fileId } = await params;
  return withContext(request, async (ctx) =>
    fileResponse(await contractsService.openContractFile(ctx, contractId, fileId)),
  );
}
