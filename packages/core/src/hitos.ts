import {
  and,
  budgetChapters,
  budgetRevisions,
  db,
  desc,
  eq,
  inArray,
  isNull,
  obraHitoChapters,
  obraHitoChecks,
  obraHitoEvents,
  obraHitoPhotos,
  obraHitos,
  or,
  projectPhotos,
  projects,
  sql,
  users,
} from "@repo/db";
import { markChanged } from "./changes";
import { clientProjectsWhere } from "./client-projects";
import { raiseStage } from "./obra-stage";
import { requireEditor, requirePurchaseClerk, type Ctx } from "./context";
import { isUniqueViolation } from "./pg-errors";
import {
  MAX_DOCUMENT_BYTES,
  type Hito,
  type HitoDetail,
  type HitoEvent,
  type HitoEventAction,
  type HitoFileKind,
} from "./contract";
import { changesOf, parse } from "./inputs/fields";
import {
  actaPhotosSchema,
  checkChangesSchema,
  hitoChangesSchema,
  hitoFileSchemas,
  hitoPaymentSchema,
  newCheckSchema,
  planSchema,
  type HitoChanges,
} from "./inputs/hitos";
import { MAX_AMOUNT_CENTS } from "./money";
import { fail, loadObra, nextPosition, requireProject, userName, type HitoRow } from "./obra-data";
import { todayInSpain } from "./obra-calc";
import { HITO_TEMPLATE } from "./obra-template";
import { isPdf, openStoredFile, projectFolder, sha256Hex, storeFiles, UnusedFiles } from "./project-files";
import type { Tx } from "./project-client";

// ─── Payment hitos (H0–H9) ───────────────────────────────────────────────────
// The project's payment plan. Each hito closes some budget chapters; once they
// are built and its checks are done, the acta fotográfica de conformidad is
// signed on paper and staff upload it, then the invoice, then record the
// payment (PROCESS.md §3.6, §8.4). What is collected from a client leaves a
// trace: every acta, invoice and payment registered, corrected or cancelled is
// logged in `obra_hito_events` with what was there before, and no PDF is
// deleted. Nothing here updates or deletes that table's rows.
// ─────────────────────────────────────────────────────────────────────────────

/** The standard plan (./obra-template), for a project that has none yet. */
export async function createDefaultHitos(tx: Tx, tenantId: string, projectId: string) {
  const rows = await tx
    .insert(obraHitos)
    .values(
      HITO_TEMPLATE.map(({ code, name, pctBp, scope, billingMoment }, position) => ({
        tenantId,
        projectId,
        code,
        name,
        pctBp,
        scope,
        billingMoment,
        position,
      })),
    )
    .returning({ id: obraHitos.id, code: obraHitos.code });
  const idOf = new Map(rows.map((r) => [r.code, r.id]));
  const chapters = HITO_TEMPLATE.flatMap((h) =>
    h.chapterCodes.map((chapterCode) => ({
      hitoId: idOf.get(h.code)!,
      tenantId,
      projectId,
      chapterCode,
    })),
  );
  const checks = HITO_TEMPLATE.flatMap((h) =>
    h.checks.map((label, position) => ({ hitoId: idOf.get(h.code)!, tenantId, label, position })),
  );
  if (chapters.length > 0) await tx.insert(obraHitoChapters).values(chapters);
  if (checks.length > 0) await tx.insert(obraHitoChecks).values(checks);
}

// ─── Reading ─────────────────────────────────────────────────────────────────

export async function listHitos(ctx: Ctx, projectId: string): Promise<Hito[]> {
  const [, { hitos }] = await Promise.all([
    requireProject(ctx.tenantId, projectId),
    loadObra(ctx.tenantId, projectId),
  ]);
  return hitos;
}

/** One hito of the project, priced and with its progress, and its history. */
export async function getHito(ctx: Ctx, projectId: string, hitoId: string): Promise<HitoDetail> {
  const [hitos, events] = await Promise.all([
    listHitos(ctx, projectId),
    hitoEvents(ctx, projectId, hitoId),
  ]);
  const hito = hitos.find((h) => h.id === hitoId);
  if (!hito) fail("not_found");
  return { ...hito, events };
}

/**
 * A hito's history, newest first. Staff-only, web-only: it is part of the
 * portal's hito page alone, never of the hito list nor of `/api/mobile/*` (the
 * client doesn't see who registered or corrected what). The storage pathnames
 * and hashes kept in each `detail` stay on the server; each PDF an event names
 * is opened with `openHitoEventFile`. An upload whose PDF is the hito's file
 * now is marked `current`.
 */
async function hitoEvents(ctx: Ctx, projectId: string, hitoId: string): Promise<HitoEvent[]> {
  const [rows, [files]] = await Promise.all([
    db
      .select({
        id: obraHitoEvents.id,
        action: obraHitoEvents.action,
        detail: obraHitoEvents.detail,
        at: obraHitoEvents.createdAt,
        userName,
      })
      .from(obraHitoEvents)
      .leftJoin(users, eq(users.id, obraHitoEvents.userId))
      .where(
        and(
          eq(obraHitoEvents.hitoId, hitoId),
          eq(obraHitoEvents.projectId, projectId),
          eq(obraHitoEvents.tenantId, ctx.tenantId),
        ),
      )
      .orderBy(desc(obraHitoEvents.createdAt)),
    db
      .select({ acta: obraHitos.actaPathname, invoice: obraHitos.invoicePathname })
      .from(obraHitos)
      .where(and(eq(obraHitos.id, hitoId), eq(obraHitos.tenantId, ctx.tenantId))),
  ]);
  return rows.map(({ at, detail, ...row }) => {
    const event = { ...row, at: at.toISOString(), detail: withoutStorage(detail) };
    if (row.action !== "acta_uploaded" && row.action !== "invoice_uploaded") return event as HitoEvent;
    const kind = row.action === "acta_uploaded" ? "acta" : "invoice";
    return { ...event, current: !!files?.[kind] && detail.pathname === files[kind] } as HitoEvent;
  });
}

/** A `detail` without any `pathname` or `sha256`, at whatever depth (`previous` has a pathname too). */
const withoutStorage = (detail: Record<string, unknown>): Record<string, unknown> =>
  JSON.parse(
    JSON.stringify(detail, (key, value: unknown) => (key === "pathname" || key === "sha256" ? undefined : value)),
  );

/** The hito, if it is the project's (checking the project too, in parallel). */
async function findHito(ctx: Ctx, projectId: string, hitoId: string) {
  const [, hito] = await Promise.all([
    requireProject(ctx.tenantId, projectId),
    db.query.obraHitos.findFirst({
      where: and(
        eq(obraHitos.id, hitoId),
        eq(obraHitos.projectId, projectId),
        eq(obraHitos.tenantId, ctx.tenantId),
      ),
    }),
  ]);
  return hito;
}

/** `billing`: the invoice and the payment, which Administración records too. */
async function hitoInProject(ctx: Ctx, projectId: string, hitoId: string, billing = false): Promise<HitoRow> {
  if (billing) requirePurchaseClerk(ctx);
  else requireEditor(ctx);
  const hito = await findHito(ctx, projectId, hitoId);
  if (!hito) fail("not_found");
  return hito;
}

type Recorded = {
  changes: Partial<typeof obraHitos.$inferInsert>;
  action: HitoEventAction;
  detail: Record<string, unknown>;
};

/**
 * Changes a hito's acta, invoice or payment and logs it, in one transaction:
 * neither happens without the other. `change` gets the row as it is, locked,
 * so what it logs as replaced is what really was there; null from it changes
 * and logs nothing (also the same thing sent again: a double click, a resend).
 * True if something was recorded.
 */
function record(
  ctx: Ctx,
  hitoId: string,
  change: (hito: HitoRow, tx: Tx) => Recorded | null | Promise<Recorded | null>,
) {
  return db.transaction(async (tx) => {
    const [hito] = await tx
      .select()
      .from(obraHitos)
      .where(and(eq(obraHitos.id, hitoId), eq(obraHitos.tenantId, ctx.tenantId)))
      .for("update");
    if (!hito) fail("not_found");
    const recorded = await change(hito, tx);
    if (!recorded) return false;
    await tx.update(obraHitos).set(recorded.changes).where(eq(obraHitos.id, hitoId));
    await tx.insert(obraHitoEvents).values({
      tenantId: ctx.tenantId,
      projectId: hito.projectId,
      hitoId,
      userId: ctx.userId,
      action: recorded.action,
      detail: recorded.detail,
    });
    return true;
  });
}

/** Every hito change shows in the app's obra (its phases and payments). */
const obraChanged = (ctx: Ctx, projectId: string) =>
  markChanged(ctx.tenantId, projectId, ["obra"]);

// ─── The plan ────────────────────────────────────────────────────────────────

type PlanChange = {
  hitoId: string;
  changes: Partial<typeof obraHitos.$inferInsert>;
  /** Null when the chapters don't change. */
  chapterCodes: string[] | null;
};

/** One hito's parsed changes (any of { name, pctBp, scope, billingMoment, chapterCodes }) as applyPlan takes them. */
function planChange(hitoId: string, body: HitoChanges): PlanChange {
  const { chapterCodes, ...changes } = changesOf(body);
  return { hitoId, changes, chapterCodes: chapterCodes === undefined ? null : [...new Set(chapterCodes)] };
}

/**
 * Applies validated changes to the project's hitos in one transaction, in
 * order. Chapters given to a hito move from whichever hito had them.
 */
async function applyPlan(ctx: Ctx, projectId: string, plan: PlanChange[]) {
  if (plan.every((p) => Object.keys(p.changes).length === 0 && p.chapterCodes === null)) return;
  const codes = plan.flatMap((p) => p.chapterCodes ?? []);
  if (codes.length > 0) {
    // Any revision's chapters: the plan may be set before one is accepted.
    const known = await db
      .selectDistinct({ code: budgetChapters.code })
      .from(budgetChapters)
      .innerJoin(budgetRevisions, eq(budgetRevisions.id, budgetChapters.revisionId))
      .where(
        and(
          eq(budgetRevisions.projectId, projectId),
          eq(budgetRevisions.tenantId, ctx.tenantId),
          inArray(budgetChapters.code, codes),
        ),
      );
    if (known.length !== new Set(codes).size) fail("unknown_chapter");
  }
  await db.transaction(async (tx) => {
    for (const { hitoId, changes, chapterCodes } of plan) {
      if (Object.keys(changes).length > 0) {
        await tx.update(obraHitos).set(changes).where(eq(obraHitos.id, hitoId));
      }
      if (chapterCodes === null) continue;
      // Its old chapters, and these codes from whichever hito had them.
      await tx
        .delete(obraHitoChapters)
        .where(
          or(
            eq(obraHitoChapters.hitoId, hitoId),
            chapterCodes.length > 0
              ? and(
                  eq(obraHitoChapters.projectId, projectId),
                  inArray(obraHitoChapters.chapterCode, chapterCodes),
                )
              : undefined,
          ),
        );
      if (chapterCodes.length === 0) continue;
      await tx.insert(obraHitoChapters).values(
        chapterCodes.map((chapterCode) => ({ hitoId, tenantId: ctx.tenantId, projectId, chapterCode })),
      );
    }
  });
  await obraChanged(ctx, projectId);
}

/** Body: any of { name, pctBp, scope, billingMoment, chapterCodes }. */
export async function updateHito(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  input: Record<string, unknown>,
) {
  await hitoInProject(ctx, projectId, hitoId);
  await applyPlan(ctx, projectId, [planChange(hitoId, parse(hitoChangesSchema, input))]);
  return { hitoId };
}

/**
 * Several hitos at once, all or nothing (the Payments tab's plan editor).
 * Body: { hitos: [{ id, name?, pctBp?, scope?, billingMoment?, chapterCodes? }] }
 */
export async function updatePlan(ctx: Ctx, projectId: string, input: Record<string, unknown>) {
  requireEditor(ctx);
  const plan = parse(planSchema, input).hitos.map(({ id, ...fields }) => planChange(id, fields));
  const ids = [...new Set(plan.map((p) => p.hitoId))];
  const [, found] = await Promise.all([
    requireProject(ctx.tenantId, projectId),
    ids.length > 0
      ? db
          .select({ id: obraHitos.id })
          .from(obraHitos)
          .where(
            and(
              inArray(obraHitos.id, ids),
              eq(obraHitos.projectId, projectId),
              eq(obraHitos.tenantId, ctx.tenantId),
            ),
          )
      : [],
  ]);
  if (found.length !== ids.length) fail("not_found");
  await applyPlan(ctx, projectId, plan);
  return { updated: plan.length };
}

// ─── Checks ──────────────────────────────────────────────────────────────────

/** Body: { label } */
export async function addCheck(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  input: Record<string, unknown>,
) {
  await hitoInProject(ctx, projectId, hitoId);
  const { label } = parse(newCheckSchema, input);
  const [check] = await db
    .insert(obraHitoChecks)
    .values({
      tenantId: ctx.tenantId,
      hitoId,
      label,
      position: nextPosition(obraHitoChecks, obraHitoChecks.position, eq(obraHitoChecks.hitoId, hitoId)),
    })
    .returning({ id: obraHitoChecks.id });
  await obraChanged(ctx, projectId);
  return { checkId: check!.id };
}

/** The check, if it is the project's (and `hitoId`'s, when given). */
async function checkInProject(ctx: Ctx, projectId: string, checkId: string, hitoId?: string) {
  requireEditor(ctx);
  const [, [check]] = await Promise.all([
    requireProject(ctx.tenantId, projectId),
    db
      .select({ id: obraHitoChecks.id })
      .from(obraHitoChecks)
      .innerJoin(obraHitos, eq(obraHitos.id, obraHitoChecks.hitoId))
      .where(
        and(
          eq(obraHitoChecks.id, checkId),
          eq(obraHitos.projectId, projectId),
          eq(obraHitos.tenantId, ctx.tenantId),
          hitoId === undefined ? undefined : eq(obraHitos.id, hitoId),
        ),
      ),
  ]);
  if (!check) fail("not_found");
}

/** Body: { label?, done? } */
export async function updateCheck(
  ctx: Ctx,
  projectId: string,
  checkId: string,
  input: Record<string, unknown>,
  hitoId?: string,
) {
  await checkInProject(ctx, projectId, checkId, hitoId);
  const changes = changesOf(parse(checkChangesSchema, input));
  if (Object.keys(changes).length > 0) {
    await db.update(obraHitoChecks).set(changes).where(eq(obraHitoChecks.id, checkId));
    await obraChanged(ctx, projectId);
  }
  return { checkId };
}

export async function deleteCheck(ctx: Ctx, projectId: string, checkId: string, hitoId?: string) {
  await checkInProject(ctx, projectId, checkId, hitoId);
  await db.delete(obraHitoChecks).where(eq(obraHitoChecks.id, checkId));
  await obraChanged(ctx, projectId);
  return { checkId };
}

// ─── Acta photos ─────────────────────────────────────────────────────────────

/** Body: { photoIds } — the project's photos for the acta fotográfica (replaces the set). */
export async function setActaPhotos(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  input: Record<string, unknown>,
) {
  await hitoInProject(ctx, projectId, hitoId);
  const ids = [...new Set(parse(actaPhotosSchema, input).photoIds)];
  if (ids.length > 0) {
    const found = await db
      .select({ id: projectPhotos.id })
      .from(projectPhotos)
      .where(
        and(
          inArray(projectPhotos.id, ids),
          eq(projectPhotos.projectId, projectId),
          eq(projectPhotos.tenantId, ctx.tenantId),
          isNull(projectPhotos.deletedAt),
        ),
      );
    if (found.length !== ids.length) fail("not_found");
  }
  await db.transaction(async (tx) => {
    await tx.delete(obraHitoPhotos).where(eq(obraHitoPhotos.hitoId, hitoId));
    if (ids.length > 0) {
      await tx
        .insert(obraHitoPhotos)
        .values(ids.map((photoId) => ({ hitoId, photoId, tenantId: ctx.tenantId })));
    }
  });
  await obraChanged(ctx, projectId);
  return { hitoId };
}

// ─── Acta and invoice files ──────────────────────────────────────────────────

const FILE_COLUMNS = {
  acta: { pathname: "actaPathname", size: "actaSizeBytes", date: "actaSignedOn" },
  invoice: { pathname: "invoicePathname", size: "invoiceSizeBytes", date: "invoicedOn" },
} as const satisfies Record<HitoFileKind, Record<string, keyof HitoRow>>;

const FILE_NAMES: Record<HitoFileKind, string> = {
  acta: "Acta de conformidad",
  invoice: "Factura",
};

/** Where a hito's acta and invoice PDFs live, every version of them. */
const hitoFolder = (tenantId: string, projectId: string, hitoId: string) =>
  `${projectFolder(tenantId, projectId)}hitos/${hitoId}/`;

/** The hito's acta or invoice as the history keeps it; null without one. */
function currentFile(hito: HitoRow, kind: HitoFileKind) {
  const columns = FILE_COLUMNS[kind];
  const pathname = hito[columns.pathname];
  return pathname ? { date: hito[columns.date], sizeBytes: hito[columns.size], pathname } : null;
}

/**
 * Body (multipart form): { file (PDF, ≤ 4 MB), date } — the date the acta was
 * signed (required), or the invoice's date (default: today). Takes the place
 * of any earlier file of that kind, which stays in storage (see the history).
 * The same PDF with the same date (and number) as the current one, sent again,
 * changes and logs nothing.
 */
export async function uploadHitoFile(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  kind: HitoFileKind,
  input: Record<string, unknown>,
) {
  // The invoice is Administración's too (it issues it); the acta stays the técnico's.
  await hitoInProject(ctx, projectId, hitoId, kind === "invoice");
  const { file } = input;
  if (!(file instanceof Blob) || file.size === 0) fail("missing_file");
  if (file.size > MAX_DOCUMENT_BYTES) fail("file_too_large");
  if (!(await isPdf(file))) fail("invalid_file_type");
  // An acta's date is required; an invoice's is today when missing or "".
  const parsed = parse(hitoFileSchemas[kind], input);
  const date = parsed.date || todayInSpain();
  // An invoice's number: given, or the one it had (a corrected PDF of the same invoice).
  const number = "number" in parsed ? parsed.number : undefined;

  const columns = FILE_COLUMNS[kind];
  const pathname = `${hitoFolder(ctx.tenantId, projectId, hitoId)}${kind}-${crypto.randomUUID()}.pdf`;
  const sha256 = await sha256Hex(file);
  let recorded = false;
  await storeFiles([{ pathname, body: file, contentType: "application/pdf" }], async () => {
    recorded = await record(ctx, hitoId, async (hito, tx) => {
      const current = currentFile(hito, kind);
      // The same PDF, date and number as the current file: sent again, nothing to record.
      const sameNumber = kind === "acta" || !number || number === hito.invoiceNumber;
      if (current?.date === date && sameNumber && (await uploadedWith(tx, hito.id, current.pathname, sha256))) {
        return null;
      }
      return {
        changes: {
          [columns.pathname]: pathname,
          [columns.size]: file.size,
          [columns.date]: date,
          ...(kind === "invoice" && number ? { invoiceNumber: number } : {}),
        },
        action: `${kind}_uploaded`,
        detail: {
          date,
          sizeBytes: file.size,
          pathname,
          sha256,
          ...(kind === "invoice" ? { number: number || hito.invoiceNumber } : {}),
          previous: current,
        },
      };
    }).catch((error: unknown) => {
      // Another hito's invoice already has that number.
      if (kind === "invoice" && isUniqueViolation(error, "obra_hitos_tenant_invoice_number_unique")) fail("duplicate_number");
      throw error;
    });
    if (!recorded) return new UnusedFiles([pathname]);
  });
  if (recorded) await obraChanged(ctx, projectId);
  return { hitoId };
}

/** In `tx`: whether the hito's file at `pathname` was uploaded with these bytes (its upload event says so). */
async function uploadedWith(tx: Tx, hitoId: string, pathname: string, sha256: string) {
  const [event] = await tx
    .select({ id: obraHitoEvents.id })
    .from(obraHitoEvents)
    .where(
      and(
        eq(obraHitoEvents.hitoId, hitoId),
        sql`${obraHitoEvents.detail}->>'pathname' = ${pathname}`,
        sql`${obraHitoEvents.detail}->>'sha256' = ${sha256}`,
      ),
    )
    .limit(1);
  return !!event;
}

/** Takes the acta or invoice off the hito. Its PDF stays in storage (see the history). */
export async function removeHitoFile(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  kind: HitoFileKind,
) {
  await hitoInProject(ctx, projectId, hitoId, kind === "invoice");
  const columns = FILE_COLUMNS[kind];
  const removed = await record(ctx, hitoId, (hito) => {
    const file = currentFile(hito, kind);
    return (
      file && {
        // An invoice taken off frees its number too; the history keeps it.
        changes: { [columns.pathname]: null, [columns.size]: null, [columns.date]: null, ...(kind === "invoice" ? { invoiceNumber: null } : {}) },
        action: `${kind}_removed`,
        detail: kind === "invoice" ? { ...file, number: hito.invoiceNumber } : file,
      }
    );
  });
  if (removed) await obraChanged(ctx, projectId);
  return { hitoId };
}

/** A hito's PDF to download; `dated` names it with its date (an earlier one, from the history). */
function openPdf(
  hito: HitoRow,
  kind: HitoFileKind,
  file: { pathname: string; date?: string | null; sizeBytes: number | null },
  dated = false,
) {
  return openStoredFile({
    pathname: file.pathname,
    filename: `${FILE_NAMES[kind]} ${hito.code}${dated && file.date ? ` ${file.date}` : ""}.pdf`,
    contentType: "application/pdf",
    sizeBytes: file.sizeBytes ?? 0,
  });
}

function openFile(hito: HitoRow | undefined, kind: HitoFileKind) {
  const file = hito && currentFile(hito, kind);
  if (!hito || !file) fail("not_found");
  return openPdf(hito, kind, file);
}

/** A hito's acta or invoice, for staff of the project's tenant. */
export async function openHitoFile(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  kind: HitoFileKind,
) {
  return openFile(await findHito(ctx, projectId, hitoId), kind);
}

/**
 * An acta or invoice PDF from the hito's history, current or not: the one an
 * event of `kind` uploaded or removed, or (`previous`) the one an upload
 * replaced. Staff of the project's tenant only, never the app. Only a pathname
 * kept in this hito's own events and inside its folder is ever served.
 */
export async function openHitoEventFile(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  kind: HitoFileKind,
  eventId: string,
  previous = false,
) {
  const [hito, [event]] = await Promise.all([
    findHito(ctx, projectId, hitoId),
    db
      .select({ detail: obraHitoEvents.detail })
      .from(obraHitoEvents)
      .where(
        and(
          eq(obraHitoEvents.id, eventId),
          eq(obraHitoEvents.hitoId, hitoId),
          eq(obraHitoEvents.projectId, projectId),
          eq(obraHitoEvents.tenantId, ctx.tenantId),
          inArray(obraHitoEvents.action, [`${kind}_uploaded`, `${kind}_removed`]),
        ),
      ),
  ]);
  if (!hito || !event) fail("not_found");
  // What `currentFile` kept when the event was logged (`record`).
  const file = (previous ? event.detail.previous : event.detail) as ReturnType<typeof currentFile> | undefined;
  if (typeof file?.pathname !== "string" || !file.pathname.startsWith(hitoFolder(ctx.tenantId, projectId, hitoId))) {
    fail("not_found");
  }
  return openPdf(hito, kind, file, true);
}

/** A hito's acta or invoice, for the client of its project (mobile app): any of their projects. */
export async function openClientHitoFile(
  tenantId: string,
  clientUserId: string,
  hitoId: string,
  kind: HitoFileKind,
) {
  const hito = await db.query.obraHitos.findFirst({
    where: and(
      eq(obraHitos.id, hitoId),
      inArray(
        obraHitos.projectId,
        db.select({ id: projects.id }).from(projects).where(clientProjectsWhere(tenantId, clientUserId)),
      ),
    ),
  });
  return openFile(hito, kind);
}

// ─── Payment ─────────────────────────────────────────────────────────────────

/** The payment registered on the hito, as the history keeps it; null without one. */
const currentPayment = (hito: HitoRow) =>
  hito.paidOn ? { paidOn: hito.paidOn, amountCents: hito.paidAmountCents } : null;

/**
 * Body: { paidOn, amountCents? } — the day it was collected (not after today
 * in Spain) and the amount (default: the hito's price with VAT), at least a
 * cent. Registering again corrects the payment: one per hito. The same day
 * and amount again change and log nothing.
 */
export async function registerPayment(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  input: Record<string, unknown>,
) {
  await hitoInProject(ctx, projectId, hitoId, true);
  const { paidOn, amountCents: given } = parse(hitoPaymentSchema, input);
  const amountCents = given ?? (await loadObra(ctx.tenantId, projectId)).hitos.find((h) => h.id === hitoId)!.totalCents;
  // Never a payment of nothing: a hito without a price yet needs its amount given.
  if (amountCents < 1 || amountCents > MAX_AMOUNT_CENTS) fail("invalid_input");
  const recorded = await record(ctx, hitoId, (hito) =>
    // The same payment sent again (a double click, a resend) is the one registered.
    hito.paidOn === paidOn && hito.paidAmountCents === amountCents
      ? null
      : {
          changes: { paidOn, paidAmountCents: amountCents },
          action: "payment_registered",
          detail: { paidOn, amountCents, previous: currentPayment(hito) },
        },
  );
  if (recorded) await obraChanged(ctx, projectId);
  // H0 paid opens stage 5, H9 paid stage 8 (also when sent again: it brings a stage lowered by hand back up).
  await raiseStage(ctx.tenantId, projectId);
  return { hitoId };
}

/** Undoes the registered payment; without one there is nothing to do. */
export async function cancelPayment(ctx: Ctx, projectId: string, hitoId: string) {
  await hitoInProject(ctx, projectId, hitoId, true);
  const cancelled = await record(ctx, hitoId, (hito) => {
    const payment = currentPayment(hito);
    return (
      payment && {
        changes: { paidOn: null, paidAmountCents: null },
        action: "payment_cancelled",
        detail: payment,
      }
    );
  });
  if (cancelled) await obraChanged(ctx, projectId);
  return { hitoId };
}
