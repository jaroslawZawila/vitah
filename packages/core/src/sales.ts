import { and, asc, db, desc, eq, isNotNull, isNull, obraHitos, obraInvoiceRequests, projects, sql, users } from "@repo/db";
import { requireAdministration, type Ctx } from "./context";
import type { InvoiceableHito, InvoiceableHitos, SalesCounts, WithdrawnInvoiceRequest } from "./contract";
import { fail, userName, userNamesById } from "./obra-data";
import { projectNotDeleted } from "./project-client";

// ─── Ventas (company-wide) ───────────────────────────────────────────────────
// Administración's view of every obra's sales. A hito the técnico marked «Hito alcanzado y facturar» on the
// project's Ventas tab (or whose contract was signed, for one invoiced at signing) waits on the list until its
// invoice is registered (on the hito's page, where Administración issues it and records the payments). Put back to
// «Pendiente», it leaves the list and shows as a correction until Administración marks it seen. Any staff member
// reads; Administración (and the técnico's roles) marks a correction seen.
// ─────────────────────────────────────────────────────────────────────────────

const requestColumns = {
  requestId: obraInvoiceRequests.id,
  hitoId: obraHitos.id,
  projectId: obraHitos.projectId,
  projectRef: projects.ref,
  address: projects.address,
  code: obraHitos.code,
  name: obraHitos.name,
  amountCents: obraInvoiceRequests.amountCents,
  clientName: obraInvoiceRequests.clientName,
  source: obraInvoiceRequests.source,
  requestedBy: userName,
  requestedAt: obraInvoiceRequests.requestedAt,
};

/** The tenant's requests of obras not deleted, joined to their hito, project and who made them. */
const requestsQuery = () =>
  db
    .select({
      ...requestColumns,
      withdrawnAt: obraInvoiceRequests.withdrawnAt,
      withdrawnById: obraInvoiceRequests.withdrawnById,
    })
    .from(obraInvoiceRequests)
    .innerJoin(obraHitos, eq(obraHitos.id, obraInvoiceRequests.hitoId))
    .innerJoin(projects, eq(projects.id, obraInvoiceRequests.projectId))
    .leftJoin(users, eq(users.id, obraInvoiceRequests.requestedById));

/** On the list to invoice: live, and the hito's invoice not registered. */
const toInvoice = (tenantId: string) =>
  and(
    eq(obraInvoiceRequests.tenantId, tenantId),
    isNull(obraInvoiceRequests.withdrawnAt),
    isNull(obraHitos.invoicedOn),
    isNull(obraHitos.paidOn),
    projectNotDeleted(),
  );

/** A correction Administración hasn't seen: withdrawn, not marked seen. */
const unseenWithdrawal = (tenantId: string) =>
  and(
    eq(obraInvoiceRequests.tenantId, tenantId),
    isNotNull(obraInvoiceRequests.withdrawnAt),
    isNull(obraInvoiceRequests.withdrawalSeenAt),
    projectNotDeleted(),
  );

/** Every obra's hitos to invoice, the oldest first, and the corrections not seen, the newest first. */
export async function listInvoiceableHitos(ctx: Ctx): Promise<InvoiceableHitos> {
  const [live, withdrawn] = await Promise.all([
    requestsQuery().where(toInvoice(ctx.tenantId)).orderBy(asc(obraInvoiceRequests.requestedAt)),
    requestsQuery().where(unseenWithdrawal(ctx.tenantId)).orderBy(desc(obraInvoiceRequests.withdrawnAt)),
  ]);
  const names = await userNamesById(
    ctx.tenantId,
    withdrawn.map((r) => r.withdrawnById),
  );
  const toHito = ({ requestedAt, withdrawnAt: _, withdrawnById: __, ...row }: (typeof live)[number]): InvoiceableHito => ({
    ...row,
    reachedAt: requestedAt.toISOString(),
  });
  return {
    hitos: live.map(toHito),
    withdrawn: withdrawn.map(
      (row): WithdrawnInvoiceRequest => ({
        ...toHito(row),
        withdrawnAt: row.withdrawnAt!.toISOString(),
        withdrawnBy: row.withdrawnById ? (names.get(row.withdrawnById) ?? null) : null,
      }),
    ),
  };
}

/** What the rail's Ventas badge counts (two counts, one query). */
export async function salesCounts(ctx: Ctx): Promise<SalesCounts> {
  const [row] = await db
    .select({
      toInvoice: sql<number>`count(*) filter (where ${toInvoice(ctx.tenantId)})`.mapWith(Number),
      withdrawn: sql<number>`count(*) filter (where ${unseenWithdrawal(ctx.tenantId)})`.mapWith(Number),
    })
    .from(obraInvoiceRequests)
    .innerJoin(obraHitos, eq(obraHitos.id, obraInvoiceRequests.hitoId))
    .innerJoin(projects, eq(projects.id, obraInvoiceRequests.projectId))
    .where(and(eq(obraInvoiceRequests.tenantId, ctx.tenantId), projectNotDeleted()));
  return row ?? { toInvoice: 0, withdrawn: 0 };
}

/** Administración saw that the técnico put a hito back to «Pendiente»: the correction leaves Ventas. Seen already: nothing. */
export async function markWithdrawalSeen(ctx: Ctx, requestId: string) {
  requireAdministration(ctx);
  const [request] = await db
    .select({ id: obraInvoiceRequests.id, withdrawnAt: obraInvoiceRequests.withdrawnAt })
    .from(obraInvoiceRequests)
    .innerJoin(projects, eq(projects.id, obraInvoiceRequests.projectId))
    .where(and(eq(obraInvoiceRequests.id, requestId), eq(obraInvoiceRequests.tenantId, ctx.tenantId), projectNotDeleted()));
  if (!request?.withdrawnAt) fail("not_found");
  await db
    .update(obraInvoiceRequests)
    .set({ withdrawalSeenAt: new Date(), withdrawalSeenById: ctx.userId })
    .where(and(eq(obraInvoiceRequests.id, requestId), isNull(obraInvoiceRequests.withdrawalSeenAt)));
  return { requestId };
}
