import { clientsService } from "@repo/core";
import { readJson, withContext } from "../../../../../lib/api";

// Admin only (403 otherwise).
// PATCH /api/v1/clients/:id body { active } → { id }: false closes the
// client's account (the app is signed out on every phone and they can't sign
// in again; nothing is deleted), true opens it again. `active` in
// GET /api/v1/clients says which. Not a boolean: 400 invalid_active.

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  return withContext(request, async (ctx) => clientsService.setClientActive(ctx, id, await readJson(request)));
}
