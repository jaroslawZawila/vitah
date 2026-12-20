import { customersService } from "@repo/core";
import { readJson, withContext } from "../../../../lib/api";

// ─── /api/v1/customers (Ventas › Clientes) ────────────────────────────────────
// GET ?q= → CustomerListItem[]: the tenant's customers, searched by name, code (CLI001), tax id, email or phone (a
// viewer sees the tax id masked) · POST { firstName, surnames?, taxId?, email?, phone?, address?, postalCode?,
// city?, province? } → { id, code } (admins, managers, Administración).
// ─────────────────────────────────────────────────────────────────────────────

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? undefined;
  return withContext(request, (ctx) =>
    customersService.listCustomers(ctx, { q }),
  );
}

export async function POST(request: Request) {
  return withContext(
    request,
    async (ctx) =>
      customersService.createCustomer(ctx, await readJson(request)),
    201,
  );
}
