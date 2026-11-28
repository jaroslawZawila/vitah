import { supplierQuotesService } from "@repo/core";
import { fileResponse, withContext } from "../../../../../../../../lib/api";

// GET /api/v1/purchases/quotes/:quoteId/files/:fileId → the file (a PDF or an e-mail), as stored.

type Params = { params: Promise<{ quoteId: string; fileId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { quoteId, fileId } = await params;
  return withContext(request, async (ctx) =>
    fileResponse(await supplierQuotesService.openQuoteFile(ctx, quoteId, fileId)),
  );
}
