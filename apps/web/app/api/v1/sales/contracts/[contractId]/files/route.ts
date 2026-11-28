import { contractsService } from "@repo/core";
import { readForm, withContext } from "../../../../../../../lib/api";

// POST /api/v1/sales/contracts/:contractId/files multipart { kind: word (.docx) | signed (PDF) | annex (PDF), file
// (≤ 4 MB), note? } → { version }: a new file of the contract; none is ever replaced or deleted.

type Params = { params: Promise<{ contractId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { contractId } = await params;
  return withContext(
    request,
    async (ctx) => contractsService.addContractFile(ctx, contractId, await readForm(request)),
    201,
  );
}
