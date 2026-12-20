import { customersService } from "@repo/core";
import { readForm, withContext } from "../../../../../../lib/api";

// POST /api/v1/customers/:id/files multipart { file } (a PDF with the customer's details, ≤ 4 MB) → { fileId }.

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(
    request,
    async (ctx) =>
      customersService.addCustomerFile(ctx, id, await readForm(request)),
    201,
  );
}
