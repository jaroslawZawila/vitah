import { supplierQuotesService } from "@repo/core";
import { readWithFiles, withContext } from "../../../../../../../lib/api";
import { reviewed } from "../../../../../../../lib/review-documents";

// POST /api/v1/purchases/quotes/:quoteId/files multipart { files (PDF, .eml, .msg; each ≤ 4 MB), data?: { offerId } }
// → { files }: adds to the request's folder (or one of its offers'). Nothing is ever replaced or deleted.

type Params = { params: Promise<{ quoteId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { quoteId } = await params;
  return withContext(
    request,
    async (ctx) => {
      const { fields, files } = await readWithFiles(request);
      return reviewed(
        ctx,
        await supplierQuotesService.addQuoteFiles(
          ctx,
          quoteId,
          files,
          typeof fields.offerId === "string" ? fields.offerId : undefined,
        ),
      );
    },
    201,
  );
}
