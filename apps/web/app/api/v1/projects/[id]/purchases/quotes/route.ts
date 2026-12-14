import { supplierQuotesService } from "@repo/core";
import { readWithFiles, withContext } from "../../../../../../../lib/api";
import { reviewed } from "../../../../../../../lib/review-documents";

// POST /api/v1/projects/:id/purchases/quotes multipart { data: { subcontractorId, chapterCode, subject,
// requestedOn, notes?, saveIncomplete? }, files (PDF, .eml, .msg) } (or JSON without files) → { quoteId }: a request
// for an offer to one supplier, for one budget chapter. The chapter gives the subject's code and the supplier the
// kind; an older client's `subjectCode` (instead of the chapter) and `kind` are still taken. Without a PDF or an
// e-mail it is refused (`missing_documents`) unless `saveIncomplete`. Its choices: GET …/quotes/form. Sent again
// with the same `Idempotency-Key` it is one request.

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(
    request,
    async (ctx) => {
      const { fields, files } = await readWithFiles(request);
      return reviewed(ctx, await supplierQuotesService.createQuote(ctx, id, fields, files));
    },
    201,
  );
}
