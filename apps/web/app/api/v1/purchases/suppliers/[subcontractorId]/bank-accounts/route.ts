import { remittancesService } from "@repo/core";
import { readJson, withContext } from "../../../../../../../lib/api";

// ─── /api/v1/purchases/suppliers/:subcontractorId/bank-accounts ──────────────
// GET → SupplierBankAccounts: the current account first (IBAN whole only for Administración, admins and managers)
// POST { iban, holder } → { accountId }: a new account, unverified; the current one is superseded
// ─────────────────────────────────────────────────────────────────────────────

type Params = { params: Promise<{ subcontractorId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { subcontractorId } = await params;
  return withContext(request, (ctx) => remittancesService.listBankAccounts(ctx, subcontractorId));
}

export async function POST(request: Request, { params }: Params) {
  const { subcontractorId } = await params;
  return withContext(
    request,
    async (ctx) => remittancesService.setBankAccount(ctx, subcontractorId, await readJson(request)),
    201,
  );
}
