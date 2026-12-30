import { projectExportService } from "@repo/core";
import { fileResponse, withContext } from "../../../../../../lib/api";

// GET /api/v1/projects/:id/export?part=&deleted=1&name= → everything of the project (ZIP): its files in folders, its records
// as datos.xlsx and datos.json. Admins only; each download is recorded. A big project comes in parts (`part`, 1 by
// default; how many, on the project's General tab), the records in the first. `deleted=1` adds the deleted records;
// `name` names the ZIP (VTH-26-001_2026-12-30 without it).

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = Object.fromEntries(new URL(request.url).searchParams);
  return withContext(request, async (ctx) => fileResponse(await projectExportService.exportProject(ctx, id, query), { download: true }));
}
