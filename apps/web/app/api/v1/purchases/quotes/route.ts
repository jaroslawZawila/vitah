import { supplierQuotesService } from "@repo/core";
import { withContext } from "../../../../../lib/api";

// ─── /api/v1/purchases/quotes ─────────────────────────────────────────────────
// GET (?projectId) → TenantQuotes: the requests for an offer, newest first. One is made on its obra:
//   POST /api/v1/projects/:id/purchases/quotes
// ─────────────────────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  const projectId = new URL(request.url).searchParams.get("projectId") ?? undefined;
  return withContext(request, (ctx) => supplierQuotesService.listQuotes(ctx, { projectId }));
}
