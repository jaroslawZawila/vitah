import { and, asc, db, eq, isNull, obraHitos, obraInvoiceRequests, projects } from "@repo/db";
import type { Ctx } from "./context";
import type { InvoiceableHitos } from "./contract";
import { projectNotDeleted } from "./project-client";

// ─── Ventas (company-wide) ───────────────────────────────────────────────────
// Administración's view of every obra's sales. A hito met (its last chapter finished on Avance) left one invoice
// request: the notice, never a second one. It shows here until the hito's invoice is registered (on the hito's
// page, where Administración issues it and records the payments). Read-only; any staff member reads.
// ─────────────────────────────────────────────────────────────────────────────

/** Every obra's hitos met and not invoiced yet, the oldest first; those of a deleted obra aside. */
export async function listInvoiceableHitos(ctx: Ctx): Promise<InvoiceableHitos> {
  const rows = await db
    .select({
      hitoId: obraHitos.id,
      projectId: obraHitos.projectId,
      projectRef: projects.ref,
      address: projects.address,
      code: obraHitos.code,
      name: obraHitos.name,
      amountCents: obraInvoiceRequests.amountCents,
      clientName: obraInvoiceRequests.clientName,
      reachedAt: obraInvoiceRequests.requestedAt,
    })
    .from(obraInvoiceRequests)
    .innerJoin(obraHitos, eq(obraHitos.id, obraInvoiceRequests.hitoId))
    .innerJoin(projects, eq(projects.id, obraInvoiceRequests.projectId))
    .where(and(eq(obraInvoiceRequests.tenantId, ctx.tenantId), isNull(obraHitos.invoicedOn), projectNotDeleted()))
    .orderBy(asc(obraInvoiceRequests.requestedAt));
  return {
    hitos: rows.map((row) => ({
      ...row,
      reachedAt: row.reachedAt.toISOString(),
    })),
  };
}
