import { and, clientProfiles, customers, db, desc, eq, projects, users, type SQL } from "@repo/db";
import { clientNameColumns, clientNameOf } from "./budget-identity";
import { lapseApprovals } from "./budget-approvals";
import { markChanged } from "./changes";
import type { ObraStage } from "./contract";
import { requireAdmin, requireAdministration, requireEditor, type Ctx } from "./context";
import { applyProjectCustomer, customerOfUser, requireCustomer } from "./customers";
import { invalid, notFound } from "./errors";
import { parse } from "./inputs/fields";
import { projectChangesSchema, projectDatesSchema, projectNamesSchema, projectSchema } from "./inputs/projects";
import { projectInTenant, projectsInTenant, requireAssignableClient, softDeleted } from "./project-client";

// Every function here takes `ctx` and filters by `ctx.tenantId`.
// A project holds exactly what the client's mobile app shows.

function checkOrder(start: Date | null | undefined, completion: Date | null | undefined) {
  if (start && completion && completion < start) throw invalid("dates_out_of_order");
}

const clientColumns = { columns: { id: true, name: true, email: true } } as const;

// The change counters are the app's business (./changes), and the reviewed
// revision the Obra tab's (./construction): not part of the project. Nor is
// the deletion mark: a project that can be read has none. The site manager
// has its own read (./contact: `getProjectSiteManager`).
const projectColumns = {
  siteManagerUserId: false,
  deletedAt: false,
  deletedById: false,
  obraReviewedRevisionId: false,
  projectRev: false,
  obraRev: false,
  photosRev: false,
  documentsRev: false,
} as const;

export async function listProjects(ctx: Ctx) {
  return db.query.projects.findMany({
    where: projectsInTenant(ctx.tenantId),
    columns: projectColumns,
    with: { client: clientColumns },
    orderBy: [desc(projects.createdAt)],
  });
}

/** An obra as the portal names it (its pickers, the line on top of a project): its code, address, stage and client. */
export type ObraName = { id: string; ref: string; address: string; stage: ObraStage; clientName: string | null };

/** The tenant's obras by name (`only`: narrowed to some), newest first: an obra's client is its customer's name (Ventas › Clientes), else the app client's. */
async function obraNames(ctx: Ctx, only?: SQL): Promise<ObraName[]> {
  const rows = await db
    .select({ id: projects.id, ref: projects.ref, address: projects.address, stage: projects.obraStage, email: users.email, ...clientNameColumns })
    .from(projects)
    .leftJoin(customers, and(eq(customers.id, projects.customerId), eq(customers.tenantId, ctx.tenantId)))
    .leftJoin(users, and(eq(users.id, projects.clientUserId), eq(users.tenantId, ctx.tenantId)))
    .leftJoin(clientProfiles, eq(clientProfiles.userId, users.id))
    .where(and(projectsInTenant(ctx.tenantId), only))
    .orderBy(desc(projects.createdAt));
  return rows.map((row) => ({
    id: row.id,
    ref: row.ref,
    address: row.address,
    stage: row.stage as ObraStage,
    clientName: clientNameOf(row) ?? row.email,
  }));
}

/** Every obra of the tenant by name. */
export const listObras = (ctx: Ctx) => obraNames(ctx);

/** One obra by name; null when it isn't there. */
export async function getObraName(ctx: Ctx, id: string): Promise<ObraName | null> {
  return (await obraNames(ctx, eq(projects.id, id)))[0] ?? null;
}

export async function getProject(ctx: Ctx, id: string) {
  const project = await db.query.projects.findFirst({
    where: projectInTenant(ctx.tenantId, id),
    columns: projectColumns,
    with: { client: clientColumns },
  });
  return project ?? null;
}

export type ProjectListItem = Awaited<ReturnType<typeof listProjects>>[number];
export type ProjectDetail = NonNullable<Awaited<ReturnType<typeof getProject>>>;

/**
 * Body: { ref, address, startDate?, completionDate?, customerId?, clientId? } — dates as YYYY-MM-DD. `customerId`
 * (Administración's roles) names its customer, and gives the project their app account if they have one;
 * `clientId` (admin only, older clients) attaches an existing app client and their customer.
 */
export async function createProject(ctx: Ctx, input: Record<string, unknown>) {
  requireEditor(ctx);
  // In the old order: ref and address (what is missing), the dates (their order), then the client.
  const { ref, address } = parse(projectNamesSchema, input);
  if (!ref || !address) throw invalid("missing_fields");
  const dates = parse(projectDatesSchema, input);
  const startDate = dates.startDate ?? null;
  const completionDate = dates.completionDate ?? null;
  checkOrder(startDate, completionDate);
  const { clientId: givenClient, customerId } = parse(projectSchema, input);
  const clientId = givenClient ?? null;
  if (clientId) requireAdmin(ctx);
  if (customerId) requireAdministration(ctx);

  // Among the projects not deleted: a deleted one's ref is free again.
  const existing = await db.query.projects.findFirst({
    where: and(projectsInTenant(ctx.tenantId), eq(projects.ref, ref)),
    columns: { id: true },
  });
  if (existing) throw invalid("ref_exists");

  return db.transaction(async (tx) => {
    // A customer named decides the app client too (their open account): a `clientId` beside it is ignored.
    if (clientId && !customerId) await requireAssignableClient(tx, ctx.tenantId, clientId);
    // The customer named (Ventas › Clientes), else the app client's own record.
    const customer = customerId
      ? await requireCustomer(ctx.tenantId, customerId, tx)
      : clientId
        ? await customerOfUser(tx, ctx.tenantId, clientId)
        : null;

    const [created] = await tx
      .insert(projects)
      .values({
        tenantId: ctx.tenantId,
        ref,
        address,
        startDate,
        completionDate,
        clientUserId: customerId ? null : clientId,
        customerId: customer?.id ?? null,
      })
      .returning({ id: projects.id });
    if (!created) throw new Error("Project insert returned no row");
    // A customer with an app account: the new home is theirs in the app (no approval can wait yet).
    if (customerId) await applyProjectCustomer(tx, ctx, created.id, { clientUserId: null }, customer);

    return { id: created.id };
  });
}

/**
 * Partial update of { address, startDate, completionDate }. Unknown keys are
 * ignored; an empty date clears it.
 */
export async function updateProject(ctx: Ctx, id: string, input: Record<string, unknown>) {
  requireEditor(ctx);
  const { address, startDate, completionDate } = parse(projectChangesSchema, input);
  const set: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
  if (address !== undefined) set.address = address;
  if (startDate !== undefined) set.startDate = startDate;
  if (completionDate !== undefined) set.completionDate = completionDate;

  // Locked, so a concurrent edit of the other date can't slip past the order check.
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ startDate: projects.startDate, completionDate: projects.completionDate })
      .from(projects)
      .where(projectInTenant(ctx.tenantId, id))
      .for("update");
    if (!current) throw notFound();
    checkOrder(
      startDate === undefined ? current.startDate : startDate,
      completionDate === undefined ? current.completionDate : completionDate,
    );
    await tx.update(projects).set(set).where(projectInTenant(ctx.tenantId, id));
  });
  await markChanged(ctx.tenantId, id, ["project"]);

  return { projectId: id };
}

/**
 * Deletes the project for its users: admin only. It is archived, not erased
 * (`deleted_at`, and who did it): its row, everything under it and its stored
 * files stay as they are, and from then on nothing lists or reaches it, in the
 * portal, the API or the client's app. Its ref is free for a new project.
 * A change its client was asked to approve stops waiting (it must not come
 * back, weeks old, with a restore). `not_found` if it isn't the tenant's, or
 * is deleted already.
 */
export async function deleteProject(ctx: Ctx, id: string) {
  requireAdmin(ctx);
  await db.transaction(async (tx) => {
    const [deleted] = await tx
      .update(projects)
      .set(softDeleted(ctx))
      .where(projectInTenant(ctx.tenantId, id))
      .returning({ id: projects.id });
    if (!deleted) throw notFound();
    await lapseApprovals(tx, id, ctx.userId);
  });
  return { projectId: id };
}
