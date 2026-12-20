import { customersService } from "@repo/core";
import { readJson, withContext } from "../../../../../lib/api";

// GET /api/v1/customers/:id → CustomerDetail (projects, app account, PDFs, history) · PATCH any of the record's
// fields → { id } (each change logged, before and after).

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, (ctx) => customersService.getCustomer(ctx, id));
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, async (ctx) =>
    customersService.updateCustomer(ctx, id, await readJson(request)),
  );
}
