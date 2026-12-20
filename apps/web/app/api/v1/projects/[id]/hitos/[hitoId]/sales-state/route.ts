import { hitosService } from "@repo/core";
import { readJson, withContext } from "../../../../../../../../lib/api";

// PUT /api/v1/projects/:id/hitos/:hitoId/sales-state { state: "pending" | "requested" } → { hitoId, state, changed }:
// the técnico's selector on the project's Ventas tab (admins, managers). «Hito alcanzado y facturar» (`requested`)
// puts the hito on Ventas' list to invoice, once; `pending` takes it off while its invoice isn't registered
// (409 `already_invoiced` after).

type Params = { params: Promise<{ id: string; hitoId: string }> };

export async function PUT(request: Request, { params }: Params) {
  const { id, hitoId } = await params;
  return withContext(request, async (ctx) =>
    hitosService.setSalesState(ctx, id, hitoId, await readJson(request)),
  );
}
