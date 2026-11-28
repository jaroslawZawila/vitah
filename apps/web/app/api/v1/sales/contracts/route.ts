import { contractsService } from "@repo/core";
import { withContext } from "../../../../../lib/api";

// GET /api/v1/sales/contracts → ContractList: every obra with an accepted revision or a contract, and its contract.
// A contract is made on its obra: POST /api/v1/projects/:id/contract.

export async function GET(request: Request) {
  return withContext(request, (ctx) => contractsService.listContracts(ctx));
}
