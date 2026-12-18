import { subcontractorsService } from "@repo/core";
import { fileResponse, withContext } from "../../../../../../../lib/api";

// GET /api/v1/subcontractors/:id/versions/:versionId → that version's PDF. Never kept in the browser's cache: a
// worker's health document must not open from it once the user may no longer see it.

type Params = { params: Promise<{ id: string; versionId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id, versionId } = await params;
  return withContext(request, async (ctx) =>
    fileResponse(await subcontractorsService.openDocumentVersion(ctx, id, versionId)),
  );
}
