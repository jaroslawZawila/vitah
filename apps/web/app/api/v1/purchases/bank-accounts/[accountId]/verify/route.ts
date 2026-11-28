import { remittancesService } from "@repo/core";
import { readJson, withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/bank-accounts/:accountId/verify { note } → { accountId }: the current account verified by
// another channel; only then it goes into a remittance.

type Params = { params: Promise<{ accountId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { accountId } = await params;
  return withContext(request, async (ctx) =>
    remittancesService.verifyBankAccount(ctx, accountId, await readJson(request)),
  );
}
