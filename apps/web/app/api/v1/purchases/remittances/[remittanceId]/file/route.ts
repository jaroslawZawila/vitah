import { remittancesService } from "@repo/core";
import { fileResponse, withContext } from "../../../../../../../lib/api";

// GET /api/v1/purchases/remittances/:remittanceId/file → the SEPA XML (pain.001.001.03), to import in the bank.

type Params = { params: Promise<{ remittanceId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { remittanceId } = await params;
  return withContext(request, async (ctx) =>
    fileResponse(await remittancesService.openRemittanceFile(ctx, remittanceId)),
  );
}
