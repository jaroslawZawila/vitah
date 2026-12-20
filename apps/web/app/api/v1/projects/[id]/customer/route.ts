import { customersService } from "@repo/core";
import { readJson, withContext } from "../../../../../../lib/api";

// PUT /api/v1/projects/:id/customer { customerId } (null for none) → { projectId }: the project's customer (Ventas ›
// Clientes), the name its budgets, contract and invoices carry. The project's app client follows: the customer's
// open app account, or none.

type Params = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, async (ctx) =>
    customersService.setProjectCustomer(ctx, id, await readJson(request)),
  );
}
