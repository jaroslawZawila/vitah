import { db, projects } from "@repo/db";
import { toCalendarDate } from "./calendar";
import { markChanged } from "./changes";
import { requireEditor, type Ctx } from "./context";
import {
  type BudgetChapter,
  type Hito,
  type MobileObra,
  type ProjectObra,
  type ProjectPhoto,
} from "./contract";
import { toBudgetChapters } from "./budget";
import { resolveClientProject } from "./client-projects";
import { parse } from "./inputs/fields";
import { stageSchema } from "./inputs/obra";
import {
  asStage,
  fail,
  loadObra,
  requireProject,
  type ObraProject,
} from "./obra-data";
import { balanceBase, buildPhases, collectedBase, obraTerm, shareBp, todayInSpain } from "./obra-calc";
import { evidenceOf, loadFirstDays } from "./obra-stage";
import { clientDates } from "./planning-calc";
import { listPhotos, photosByChapter } from "./photos";
import { projectInTenant } from "./project-client";

// ─── Obra ────────────────────────────────────────────────────────────────────
// The construction process of a project as a whole: its stage (1–8), progress
// from the budget, payments from the hitos, and the works' calendar. The
// portal's Obra page and the app's Obra tab read from here.
// ─────────────────────────────────────────────────────────────────────────────

/** The works' calendar between two days, as of today; null without both. */
const termOf = ({ startDate, completionDate }: { startDate: string | null; completionDate: string | null }) =>
  startDate && completionDate ? obraTerm(startDate, completionDate, todayInSpain()) : null;

/** The project's own dates, as calendar days. */
const projectDates = (project: Pick<ObraProject, "startDate" | "completionDate">) => ({
  startDate: toCalendarDate(project.startDate),
  completionDate: toCalendarDate(project.completionDate),
});

/** What the hitos have collected, without VAT: in full, or the part their payments so far pay. */
const collectedCents = (hitos: Hito[]) => hitos.reduce((sum, h) => sum + collectedBase(h), 0);

/** What the invoiced hitos not collected in full still owe, without VAT. */
const invoicedUnpaid = (hitos: Hito[]) =>
  hitos.filter((h) => h.status === "invoiced").reduce((sum, h) => sum + balanceBase(h), 0);

/** Which hito closes each chapter code. */
const hitoByChapter = (hitos: Hito[]) =>
  new Map(hitos.flatMap((h) => h.chapters.map((c) => [c.code, h.code] as const)));

export async function getObra(ctx: Ctx, projectId: string): Promise<ProjectObra> {
  const [project, obra, firsts] = await Promise.all([
    requireProject(ctx.tenantId, projectId),
    loadObra(ctx.tenantId, projectId),
    loadFirstDays(ctx.tenantId, projectId),
  ]);
  const { revision, chapters, progress, vatRateBp, hitos } = obra;
  const hitoOf = hitoByChapter(hitos);
  const paidCents = collectedCents(hitos);
  const invoicedUnpaidCents = invoicedUnpaid(hitos);

  return {
    stage: asStage(project.obraStage),
    stageEvidence: evidenceOf(obra, firsts),
    budget: revision && {
      revisionId: revision.id,
      number: revision.number,
      reference: revision.reference,
      totalCents: progress.totalCents,
      vatRateBp,
      acceptedAt: revision.acceptedAt?.toISOString() ?? null,
    },
    executedCents: progress.executedCents,
    progressPct: progress.progressPct,
    paidCents,
    invoicedUnpaidCents,
    toInvoiceCents: progress.totalCents - paidCents - invoicedUnpaidCents,
    planPctBp: hitos.reduce((sum, h) => sum + h.pctBp, 0),
    term: termOf(projectDates(project)),
    chapters: chapters.map(({ code, name, totalCents, executedCents, progressPct, status }) => ({
      code,
      name,
      totalCents,
      executedCents,
      progressPct,
      status,
      shareBp: shareBp(totalCents, progress.totalCents),
      hitoCode: hitoOf.get(code) ?? null,
    })),
    hitos,
  };
}

/**
 * Body: { stage: 1–8 }. The stage moves up on its own as the evidence comes
 * in (./obra-stage); this sets it by hand, up or down.
 */
export async function setStage(ctx: Ctx, projectId: string, input: Record<string, unknown>) {
  requireEditor(ctx);
  await requireProject(ctx.tenantId, projectId);
  const { stage } = parse(stageSchema, input);
  await db
    .update(projects)
    .set({ obraStage: stage, updatedAt: new Date() })
    .where(projectInTenant(ctx.tenantId, projectId));
  await markChanged(ctx.tenantId, projectId, ["obra"]);
  return { stage };
}

/** One chapter of the accepted budget, with the hito that closes it and its photos. */
export async function getChapter(
  ctx: Ctx,
  projectId: string,
  code: string,
): Promise<{ chapter: BudgetChapter; hito: Hito | null; photos: ProjectPhoto[] }> {
  const [{ revision, chapters, progress, hitos }, photos] = await Promise.all([
    loadObra(ctx.tenantId, projectId),
    // Checks the project is in the tenant.
    listPhotos(ctx, projectId, { chapterCode: code }),
  ]);
  if (!revision) fail("no_budget");
  const own = chapters.filter((c) => c.code === code);
  if (own.length === 0) fail("not_found");
  // Not compared with the previous revision here: that is the Budget's view.
  // The contract's lines are priced already: the total is the price.
  const priced = own.map((c) => ({ ...c, priceCents: c.totalCents }));
  const [chapter] = toBudgetChapters(priced, null, progress.totalCents, hitoByChapter(hitos));
  return {
    chapter: chapter!,
    hito: hitos.find((h) => h.chapters.some((c) => c.code === code)) ?? null,
    photos,
  };
}

// ─── Mobile app ──────────────────────────────────────────────────────────────

/**
 * The Obra tab of the client's app, for their project `projectId` (else their
 * default one): null when none is attached. Called with the client's own
 * identity (from their mobile token).
 */
export async function getClientObra(
  tenantId: string,
  clientUserId: string,
  projectId?: string | null,
): Promise<MobileObra | null> {
  const project = await resolveClientProject(tenantId, clientUserId, projectId);
  if (!project) return null;
  const stage = asStage(project.obraStage);
  const [{ progress, vatRateBp, hitos, planDates, progressRows }, photos] = await Promise.all([
    loadObra(tenantId, project.id),
    photosByChapter(tenantId, project.id),
  ]);
  // The client sees the calendar of the dates they're told (the approved plan's,
  // else the project's).
  const told = clientDates(planDates, projectDates(project));
  const ended = new Map(progressRows.flatMap((r) => (r.actualEnd ? [[r.chapterCode, r.actualEnd] as const] : [])));
  const phases = hitos.length > 0 ? buildPhases(stage, hitos, photos, planDates, ended) : [];

  return {
    stage,
    progressPct: progress.progressPct,
    totalCents: progress.totalCents,
    vatRateBp,
    paidCents: collectedCents(hitos),
    term: termOf(told),
    phases,
    currentPhaseKey: phases.find((p) => p.status !== "done")?.key ?? null,
    hitos,
  };
}
