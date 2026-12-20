import { customersService } from "@repo/core";
import { fileResponse, withContext } from "../../../../../../../lib/api";

// GET /api/v1/customers/:id/files/:fileId → the PDF (staff).

type Params = { params: Promise<{ id: string; fileId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id, fileId } = await params;
  return withContext(request, async (ctx) =>
    fileResponse(await customersService.openCustomerFile(ctx, id, fileId)),
  );
}
