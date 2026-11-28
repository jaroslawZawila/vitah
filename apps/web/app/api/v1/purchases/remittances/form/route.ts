import { remittancesService } from "@repo/core";
import { withContext } from "../../../../../../lib/api";

// GET /api/v1/purchases/remittances/form → RemittanceForm: every invoice owing something, and why one can't go in.

export async function GET(request: Request) {
  return withContext(request, (ctx) => remittancesService.getRemittanceForm(ctx));
}
