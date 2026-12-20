import { salesService } from "@repo/core";
import { withContext } from "../../../../../lib/api";

// GET /api/v1/sales/invoiceable → InvoiceableHitos { hitos, withdrawn }: every obra's hitos the técnico marked «Hito
// alcanzado y facturar» (or whose contract was signed, for one invoiced at signing) and not invoiced yet, the oldest
// first; and the ones put back to «Pendiente» that Administración hasn't marked seen (POST …/:requestId/seen). The
// invoice is registered on the hito (PUT …/projects/:id/hitos/:hitoId/files/invoice).

export async function GET(request: Request) {
  return withContext(request, (ctx) => salesService.listInvoiceableHitos(ctx));
}
