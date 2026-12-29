import {
  and,
  asc,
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
  obraHitoPayments,
  obraHitoPhotos,
  obraHitos,
  obraInvoiceRequests,
  or,
  projectPhotos,
  projects,
  sql,
  users,
} from "@repo/db";
import { markChanged } from "./changes";
import { clientProjectsWhere } from "./client-projects";
import { raiseStage } from "./obra-stage";
import { projectClientNames } from "./budget-identity";
import { requireEditor, requirePurchaseClerk, requireTechnician, type Ctx } from "./context";
import { idempotent, type Once } from "./idempotency";
import { isUniqueViolation } from "./pg-errors";
import {
  MAX_DOCUMENT_BYTES,
  type Hito,
  type HitoDetail,
  type HitoEvent,
  type HitoEventAction,
  type HitoFileKind,
  type HitoPayment,
  type InvoiceRequestSource,
} from "./contract";
import { changesOf, parse } from "./inputs/fields";
import {
  actaPhotosSchema,
  checkChangesSchema,
  hitoChangesSchema,
  hitoFileSchemas,
  hitoPaymentSchema,
  hitoSalesStateSchema,
  newCheckSchema,
  newHitoPaymentSchema,
  planSchema,
  type HitoChanges,
} from "./inputs/hitos";
import { MAX_AMOUNT_CENTS } from "./money";
import { CONTINGENCY_CHAPTER } from "./contract";
import { fail, loadObra, nextPosition, requireProject, userName, userNamesById, type HitoRow, type LoadedObra } from "./obra-data";
import { todayInSpain } from "./obra-calc";
import { HITO_TEMPLATE } from "./obra-template";
import { PHOTO_EXTENSIONS, readImage } from "./photo-image";
import { isPdf, openStoredFile, projectFolder, sha256Hex, storeFiles, UnusedFiles, uploadedName } from "./project-files";
import type { Tx } from "./project-client";

// ─── Payment hitos (H0–H9) ───────────────────────────────────────────────────
// The project's payment plan. Each hito closes some budget chapters; once it is
// reached the técnico marks it, Administración uploads its invoice and records
// the payments. The conditions for the acta (checks), the acta fotográfica and
// its photos left the portal on 2026-12-29: no rule reads them any more (but the
// warranty, which still starts on an acta H9 holds, and the app's phases, which
// keep an old acta's day as their end); their functions stay,
// deprecated, for `/api/v1`. What is collected from a client leaves a
// trace: every acta, invoice and payment registered, corrected or cancelled is
// logged in `obra_hito_events` with what was there before, and no PDF is
// deleted. Nothing here updates or deletes that table's rows.
// ─────────────────────────────────────────────────────────────────────────────

/** The standard plan (./obra-template), for a project that has none yet. */
export async function createDefaultHitos(tx: Tx, tenantId: string, projectId: string) {
  const rows = await tx
    .insert(obraHitos)
    .values(
      HITO_TEMPLATE.map(({ code, name, pctBp, scope, billingMoment, invoiceOnSigning = false }, position) => ({
        tenantId,
        projectId,
        code,
        name,
        pctBp,
        scope,
        billingMoment,
        invoiceOnSigning,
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
  const [hitos, payments, events] = await Promise.all([
    listHitos(ctx, projectId),
    hitoPayments(ctx, projectId, hitoId),
    hitoEvents(ctx, projectId, hitoId),
  ]);
  const hito = hitos.find((h) => h.id === hitoId);
  if (!hito) fail("not_found");
  return { ...hito, payments, events };
}

/** Every payment registered on the hito, cancelled ones too, the oldest first. */
async function hitoPayments(ctx: Ctx, projectId: string, hitoId: string): Promise<HitoPayment[]> {
  const rows = await db
    .select()
    .from(obraHitoPayments)
    .where(
      and(
        eq(obraHitoPayments.hitoId, hitoId),
        eq(obraHitoPayments.projectId, projectId),
        eq(obraHitoPayments.tenantId, ctx.tenantId),
      ),
    )
    .orderBy(asc(obraHitoPayments.paidOn), asc(obraHitoPayments.createdAt));
  const names = await userNamesById(
    ctx.tenantId,
    rows.flatMap((p) => [p.createdById, p.cancelledById]),
  );
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  return rows.map((p) => ({
    id: p.id,
    paidOn: p.paidOn,
    amountCents: p.amountCents,
    note: p.note,
    proof: p.proofPathname ? { filename: p.proofFilename ?? "", sizeBytes: p.proofSizeBytes ?? 0 } : null,
    createdBy: nameOf(p.createdById),
    createdAt: p.createdAt.toISOString(),
    cancelledAt: p.cancelledAt?.toISOString() ?? null,
    cancelledBy: nameOf(p.cancelledById),
  }));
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

/** One hito's parsed changes (any of { name, pctBp, scope, billingMoment, invoiceOnSigning, chapterCodes }) as applyPlan takes them. */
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

/** Body: any of { name, pctBp, scope, billingMoment, invoiceOnSigning, chapterCodes }. */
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

// ─── Checks (deprecated: API only) ──────────────────────────────────────────────────────────────────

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

// ─── Acta photos (deprecated: API only) ─────────────────────────────────────────────────────────────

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

// ─── Ventas: the list to invoice ─────────────────────────────────────────────
// A hito goes on Ventas' list to invoice when the técnico marks it «Hito alcanzado y facturar» (or the contract it
// is invoiced at is signed), once: one live request per hito. Back to «Pendiente» before its invoice is registered,
// the request is withdrawn, kept as history, and shows on Ventas until Administración marks the correction seen.

type HitoForRequest = Pick<Hito, "id" | "code" | "name" | "amountCents" | "chapters">;

/** In `tx`: the hito's live request (on the list to invoice), if any. */
async function liveRequest(tx: Tx, hitoId: string) {
  const [request] = await tx
    .select({ id: obraInvoiceRequests.id, source: obraInvoiceRequests.source })
    .from(obraInvoiceRequests)
    .where(and(eq(obraInvoiceRequests.hitoId, hitoId), isNull(obraInvoiceRequests.withdrawnAt)));
  return request;
}

/** In `tx`: one entry of the hito's history that changes nothing on the hito's row. */
async function logEvent(
  tx: Tx,
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  action: HitoEventAction,
  detail: Record<string, unknown>,
) {
  await tx.insert(obraHitoEvents).values({ tenantId: ctx.tenantId, projectId, hitoId, userId: ctx.userId, action, detail });
}

/**
 * In `tx`, the hito locked by the caller: puts it on the list to invoice with what Administración needs (its price
 * without VAT, a description, the customer's name) unless it is there already. True when this call put it there.
 */
async function putOnList(
  tx: Tx,
  ctx: Ctx,
  projectId: string,
  hito: HitoForRequest,
  source: InvoiceRequestSource,
  clientName: string | null,
) {
  const codes = hito.chapters.map((c) => c.code).filter((code) => code !== CONTINGENCY_CHAPTER);
  const [made] = await tx
    .insert(obraInvoiceRequests)
    .values({
      tenantId: ctx.tenantId,
      projectId,
      hitoId: hito.id,
      source,
      amountCents: hito.amountCents,
      description: `${hito.code} ${hito.name}${codes.length > 0 ? ` (${codes.join(", ")})` : ""}`,
      clientName,
      requestedById: ctx.userId,
    })
    // A live request already there (the same click twice, or the contract signed again): nothing to add.
    .onConflictDoNothing()
    .returning({ id: obraInvoiceRequests.id });
  if (made) await logEvent(tx, ctx, projectId, hito.id, "invoice_requested", { source });
  return !!made;
}

/** The hito's row, locked in `tx`. */
async function lockedHito(tx: Tx, ctx: Ctx, hitoId: string) {
  const [hito] = await tx
    .select()
    .from(obraHitos)
    .where(and(eq(obraHitos.id, hitoId), eq(obraHitos.tenantId, ctx.tenantId)))
    .for("update");
  if (!hito) fail("not_found");
  return hito;
}

/**
 * Body: { state: "pending" | "requested" } — the técnico's selector on the project's Ventas tab (admins and
 * managers). «Hito alcanzado y facturar» puts the hito on Ventas' list to invoice, once; «Pendiente» takes it off
 * while its invoice is not registered (`already_invoiced` after). The same state again changes nothing.
 * → { hitoId, state, changed }
 */
export async function setSalesState(ctx: Ctx, projectId: string, hitoId: string, input: Record<string, unknown>) {
  requireTechnician(ctx);
  const found = await findHito(ctx, projectId, hitoId);
  if (!found) fail("not_found");
  const { state } = parse(hitoSalesStateSchema, input);
  // Priced and named outside the transaction (the same reads as the hito list).
  const [obra, names] =
    state === "requested"
      ? await Promise.all([loadObra(ctx.tenantId, projectId), projectClientNames(ctx.tenantId, [projectId])])
      : [null, null];
  const changed = await db.transaction(async (tx) => {
    const hito = await lockedHito(tx, ctx, hitoId);
    if (hito.invoicedOn || hito.paidOn) fail("already_invoiced");
    if (state === "requested") {
      const priced = obra!.hitos.find((h) => h.id === hitoId)!;
      return putOnList(tx, ctx, projectId, priced, "manual", names!.get(projectId) ?? null);
    }
    const live = await liveRequest(tx, hitoId);
    if (!live) return false;
    await tx
      .update(obraInvoiceRequests)
      .set({ withdrawnAt: new Date(), withdrawnById: ctx.userId })
      .where(eq(obraInvoiceRequests.id, live.id));
    await logEvent(tx, ctx, projectId, hitoId, "invoice_request_withdrawn", { source: live.source });
    return true;
  });
  // Marked, the app shows it reached.
  if (changed) await obraChanged(ctx, projectId);
  return { hitoId, state, changed };
}

/**
 * In `tx`, after a contract of the project was confirmed signed: every hito invoiced at signing (H0) that is not
 * invoiced and not on the list goes on it. `obra` and `clientName` are read by the caller before its transaction;
 * after it, the caller marks the `obra` counter.
 */
export async function requestSigningInvoices(
  tx: Tx,
  ctx: Ctx,
  projectId: string,
  obra: Pick<LoadedObra, "hitos">,
  clientName: string | null,
) {
  for (const hito of obra.hitos.filter((h) => h.invoiceOnSigning)) {
    const row = await lockedHito(tx, ctx, hito.id);
    if (!row.invoiceOnSigning || row.invoicedOn || row.paidOn) continue;
    await putOnList(tx, ctx, projectId, hito, "signing", clientName);
  }
}

// ─── Payments ────────────────────────────────────────────────────────────────
// Each collection received for a hito, with its proof: partial ones add up, and the hito is «Pago realizado» once
// they reach its price with VAT (`obra_hitos.paid_on` then holds the day of the last of them, `paid_amount_cents`
// their sum). A payment registered by mistake is cancelled, never deleted.

/** In `tx`: what the hito's live payments add up to, and the day of the last of them. */
async function livePayments(tx: Tx, hitoId: string) {
  const [row] = await tx
    .select({
      cents: sql<number>`coalesce(sum(${obraHitoPayments.amountCents}), 0)::bigint`.mapWith(Number),
      lastOn: sql<string | null>`max(${obraHitoPayments.paidOn})::text`,
    })
    .from(obraHitoPayments)
    .where(and(eq(obraHitoPayments.hitoId, hitoId), isNull(obraHitoPayments.cancelledAt)));
  return row ?? { cents: 0, lastOn: null };
}

/**
 * In `tx`: the hito collected in full or not, from its live payments, written on its row. A hito without a price
 * yet (no accepted budget) is collected by any payment, as the one payment it had was.
 */
async function settle(tx: Tx, hitoId: string, totalCents: number) {
  const { cents, lastOn } = await livePayments(tx, hitoId);
  const full = cents > 0 && (totalCents <= 0 || cents >= totalCents);
  await tx
    .update(obraHitos)
    .set(full ? { paidOn: lastOn, paidAmountCents: cents } : { paidOn: null, paidAmountCents: null })
    .where(eq(obraHitos.id, hitoId));
}

/**
 * In `tx`, the hito locked: a payment the code from before payments were rows registered (during a rollback, or by
 * an older Preview on the shared database) is on the hito's row alone: it becomes its first live payment, so it can
 * be cancelled, and counts in what is still owed. New code never leaves a paid hito without a live payment.
 */
async function adoptLegacyPayment(tx: Tx, ctx: Ctx, hito: HitoRow) {
  if (!hito.paidOn || !hito.paidAmountCents) return;
  const [live] = await tx
    .select({ id: obraHitoPayments.id })
    .from(obraHitoPayments)
    .where(and(eq(obraHitoPayments.hitoId, hito.id), isNull(obraHitoPayments.cancelledAt)))
    .limit(1);
  if (live) return;
  await tx.insert(obraHitoPayments).values({
    tenantId: ctx.tenantId,
    projectId: hito.projectId,
    hitoId: hito.id,
    paidOn: hito.paidOn,
    amountCents: hito.paidAmountCents,
  });
}

/** The hito's price with VAT, as the hito list computes it. */
async function priceOf(ctx: Ctx, projectId: string, hitoId: string) {
  return (await loadObra(ctx.tenantId, projectId)).hitos.find((h) => h.id === hitoId)!.totalCents;
}

/** A payment's proof: a PDF or an image (by its bytes) → its type; null without a file. */
async function proofOf(file: unknown) {
  if (!(file instanceof Blob) || file.size === 0) return null;
  if (file.size > MAX_DOCUMENT_BYTES) fail("file_too_large");
  if (await isPdf(file)) return { file, contentType: "application/pdf", extension: "pdf" };
  const image = await readImage(file);
  if (!image) fail("invalid_file_type");
  return { file, contentType: image.contentType, extension: PHOTO_EXTENSIONS[image.contentType] };
}

/**
 * Body (multipart form): { paidOn, amountCents?, note?, file? } — one collection more: the day (not after today in
 * Spain), the amount with VAT (what is still to collect when missing or blank; never past it, `exceeds_amount`),
 * a note and its proof (PDF or image, ≤ 4 MB). Administración and the técnico's roles. → { hitoId, paymentId }
 */
export async function addPayment(ctx: Ctx, projectId: string, hitoId: string, input: Record<string, unknown>) {
  await hitoInProject(ctx, projectId, hitoId, true);
  // Sent again with its idempotency key (a double click, a retry): the first payment's answer, nothing new.
  return idempotent<{ hitoId: string; paymentId: string }>(ctx, "hito.payment.create", { hitoId }, input, (once) =>
    recordPayment(ctx, projectId, hitoId, input, once),
  );
}

async function recordPayment(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  input: Record<string, unknown>,
  once: Once<{ hitoId: string; paymentId: string }>,
) {
  const { paidOn, amountCents: given, note } = parse(newHitoPaymentSchema, input);
  const proof = await proofOf(input.file);
  const totalCents = await priceOf(ctx, projectId, hitoId);
  const paymentId = crypto.randomUUID();
  const pathname = proof && `${hitoFolder(ctx.tenantId, projectId, hitoId)}payment-${paymentId}.${proof.extension}`;
  const files = proof && pathname ? [{ pathname, body: proof.file, contentType: proof.contentType }] : [];
  let result!: { hitoId: string; paymentId: string };
  await storeFiles(files, () =>
    db.transaction((tx) => once(tx, async () => {
      await adoptLegacyPayment(tx, ctx, await lockedHito(tx, ctx, hitoId));
      const { cents } = await livePayments(tx, hitoId);
      const balance = totalCents - cents;
      const amountCents = typeof given === "number" ? given : balance;
      // Nothing left to collect (and no amount given), or a hito without a price and no amount.
      if (amountCents < 1) fail(totalCents > 0 ? "exceeds_amount" : "invalid_input");
      if (totalCents > 0 && amountCents > balance) fail("exceeds_amount");
      await tx.insert(obraHitoPayments).values({
        id: paymentId,
        tenantId: ctx.tenantId,
        projectId,
        hitoId,
        paidOn,
        amountCents,
        note,
        createdById: ctx.userId,
        ...(proof && pathname
          ? {
              proofFilename: uploadedName(proof.file, `Justificante.${proof.extension}`),
              proofPathname: pathname,
              proofContentType: proof.contentType,
              proofSizeBytes: proof.file.size,
            }
          : {}),
      });
      await settle(tx, hitoId, totalCents);
      await logEvent(tx, ctx, projectId, hitoId, "payment_registered", { paymentId, paidOn, amountCents, previous: null });
      return { hitoId, paymentId };
    }).then((done) => (result = done))),
  );
  await obraChanged(ctx, projectId);
  // H0 paid opens stage 5, H9 paid stage 8.
  await raiseStage(ctx.tenantId, projectId);
  return result;
}

/** Cancels one of the hito's payments (its row and proof stay, with when and who). Cancelled already: nothing. */
export async function cancelHitoPayment(ctx: Ctx, projectId: string, hitoId: string, paymentId: string) {
  await hitoInProject(ctx, projectId, hitoId, true);
  const totalCents = await priceOf(ctx, projectId, hitoId);
  const cancelled = await db.transaction(async (tx) => {
    await lockedHito(tx, ctx, hitoId);
    const [payment] = await tx
      .select()
      .from(obraHitoPayments)
      .where(and(eq(obraHitoPayments.id, paymentId), eq(obraHitoPayments.hitoId, hitoId)));
    if (!payment) fail("not_found");
    if (payment.cancelledAt) return false;
    await tx
      .update(obraHitoPayments)
      .set({ cancelledAt: new Date(), cancelledById: ctx.userId })
      .where(eq(obraHitoPayments.id, paymentId));
    await settle(tx, hitoId, totalCents);
    await logEvent(tx, ctx, projectId, hitoId, "payment_cancelled", {
      paymentId,
      paidOn: payment.paidOn,
      amountCents: payment.amountCents,
    });
    return true;
  });
  if (cancelled) await obraChanged(ctx, projectId);
  return { hitoId };
}

/** A payment's proof, for staff of the project's tenant. */
export async function openPaymentProof(ctx: Ctx, projectId: string, hitoId: string, paymentId: string) {
  const [hito, [payment]] = await Promise.all([
    findHito(ctx, projectId, hitoId),
    db
      .select()
      .from(obraHitoPayments)
      .where(
        and(
          eq(obraHitoPayments.id, paymentId),
          eq(obraHitoPayments.hitoId, hitoId),
          eq(obraHitoPayments.tenantId, ctx.tenantId),
        ),
      ),
  ]);
  if (!hito || !payment?.proofPathname) fail("not_found");
  return openStoredFile({
    pathname: payment.proofPathname,
    filename: payment.proofFilename ?? `Justificante ${hito.code}`,
    contentType: payment.proofContentType ?? "application/octet-stream",
    sizeBytes: payment.proofSizeBytes ?? 0,
  });
}

/** The live payments as the old single payment's history kept it: one payment, or their sum on the last day. */
async function currentPayment(tx: Tx, hitoId: string) {
  const { cents, lastOn } = await livePayments(tx, hitoId);
  return lastOn ? { paidOn: lastOn, amountCents: cents } : null;
}

/**
 * The old single payment (PUT …/payment, kept for API clients). Body: { paidOn, amountCents? } — the day it was
 * collected (not after today in Spain) and the amount (default: the hito's price with VAT), at least a cent. It
 * takes the place of every payment the hito has (they are cancelled) and marks the hito paid, whatever the amount,
 * as it always did; the same one payment again changes nothing.
 */
export async function registerPayment(
  ctx: Ctx,
  projectId: string,
  hitoId: string,
  input: Record<string, unknown>,
) {
  await hitoInProject(ctx, projectId, hitoId, true);
  const { paidOn, amountCents: given } = parse(hitoPaymentSchema, input);
  const totalCents = await priceOf(ctx, projectId, hitoId);
  const amountCents = given ?? totalCents;
  // Never a payment of nothing: a hito without a price yet needs its amount given.
  if (amountCents < 1 || amountCents > MAX_AMOUNT_CENTS) fail("invalid_input");
  const recorded = await db.transaction(async (tx) => {
    await adoptLegacyPayment(tx, ctx, await lockedHito(tx, ctx, hitoId));
    const live = await tx
      .select({ id: obraHitoPayments.id, paidOn: obraHitoPayments.paidOn, amountCents: obraHitoPayments.amountCents })
      .from(obraHitoPayments)
      .where(and(eq(obraHitoPayments.hitoId, hitoId), isNull(obraHitoPayments.cancelledAt)));
    // The same payment sent again (a double click, a resend) is the one registered.
    if (live.length === 1 && live[0]!.paidOn === paidOn && live[0]!.amountCents === amountCents) return false;
    // What the history keeps as replaced: the live payments, as one (their sum, on the last day).
    const previous =
      live.length > 0
        ? { paidOn: live.map((p) => p.paidOn).sort().at(-1)!, amountCents: live.reduce((sum, p) => sum + p.amountCents, 0) }
        : null;
    if (live.length > 0) {
      await tx
        .update(obraHitoPayments)
        .set({ cancelledAt: new Date(), cancelledById: ctx.userId })
        .where(inArray(obraHitoPayments.id, live.map((p) => p.id)));
    }
    const [payment] = await tx
      .insert(obraHitoPayments)
      .values({ tenantId: ctx.tenantId, projectId, hitoId, paidOn, amountCents, createdById: ctx.userId })
      .returning({ id: obraHitoPayments.id });
    // As this endpoint always did: its one payment marks the hito paid, whatever its amount.
    await tx.update(obraHitos).set({ paidOn, paidAmountCents: amountCents }).where(eq(obraHitos.id, hitoId));
    await logEvent(tx, ctx, projectId, hitoId, "payment_registered", { paymentId: payment!.id, paidOn, amountCents, previous });
    return true;
  });
  if (recorded) await obraChanged(ctx, projectId);
  // H0 paid opens stage 5, H9 paid stage 8 (also when sent again: it brings a stage lowered by hand back up).
  await raiseStage(ctx.tenantId, projectId);
  return { hitoId };
}

/** The old single payment's undo (DELETE …/payment): cancels every payment the hito has; without one, nothing. */
export async function cancelPayment(ctx: Ctx, projectId: string, hitoId: string) {
  await hitoInProject(ctx, projectId, hitoId, true);
  const totalCents = await priceOf(ctx, projectId, hitoId);
  const cancelled = await db.transaction(async (tx) => {
    await adoptLegacyPayment(tx, ctx, await lockedHito(tx, ctx, hitoId));
    const payment = await currentPayment(tx, hitoId);
    if (!payment) return false;
    await tx
      .update(obraHitoPayments)
      .set({ cancelledAt: new Date(), cancelledById: ctx.userId })
      .where(and(eq(obraHitoPayments.hitoId, hitoId), isNull(obraHitoPayments.cancelledAt)));
    await settle(tx, hitoId, totalCents);
    await logEvent(tx, ctx, projectId, hitoId, "payment_cancelled", payment);
    return true;
  });
  if (cancelled) await obraChanged(ctx, projectId);
  return { hitoId };
}
