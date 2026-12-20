import { customersService } from "@repo/core";
import { readJson, withContext } from "../../../../../../lib/api";

// POST /api/v1/customers/:id/app-account { email, password } → { userId } (admins): the customer's app login, which
// must choose its own password first; their projects without an app client get it. The account is then managed as
// any client's (/api/v1/clients/:id: password, closing, the deletion request).

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(
    request,
    async (ctx) =>
      customersService.createAppAccount(ctx, id, await readJson(request)),
    201,
  );
}
