import {
  and,
  asc,
  db,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  projects,
  purchaseOrders,
  sql,
  subcontractors,
  supplierOfferLines,
  supplierOffers,
  supplierQuoteEvents,
  supplierQuoteFiles,
  supplierQuotes,
  users,
  type SQL,
} from "@repo/db";
import { requireAdministration, requireTechnician, type Ctx } from "./context";
import {
  CONTINGENCY_CHAPTER,
  MAX_DOCUMENT_BYTES,
  QUOTE_FILE_EXTENSIONS,
  offerCode,
  subjectCodeOfChapter,
  supplierCodeOf,
  type ApprovedOffers,
  type ProjectOffers,
  type PurchaseKind,
  type SupplierOffer,
  type SupplierQuoteDetail,
  type SupplierQuoteFileKind,
  type SupplierQuoteForm,
  type SupplierQuoteListItem,
  type TenantQuotes,
} from "./contract";
import { TEMPLATE_CHAPTERS } from "./budget-template";
import { idempotent, type Once } from "./idempotency";
import { parse } from "./inputs/fields";
import { cancelQuoteSchema, newOfferSchema, newQuoteSchema } from "./inputs/supplier-quotes";
import { fail, groupBy, loadBudget, requireProject, userName, userNamesById } from "./obra-data";
import { inLiveProject, projectInTenant, projectNotDeleted, type Tx } from "./project-client";
import { loadQuoteChecks, offerWarnings } from "./purchase-check-data";
import {
  isPdf,
  openStoredFile,
  projectFolder,
  sha256Hex,
  storeFiles,
  UnusedFiles,
  uploadedName,
  type StoredFile,
} from "./project-files";
import {
  MAX_EVENTS,
  contractLines,
  contractedLines,
  linesOfContract,
  loadProjectOrders,
  placeLinkedOrder,
  requireSupplierKind,
  type ContractChapters,
} from "./purchasing";
import { logQuoteEvent } from "./supplier-offer-data";
import { ensureSupplierNumber } from "./supplier-number";

// ─── Quote requests and received offers (Compras › Solicitudes de oferta) ───
// Administración (and admins and managers) ask ONE registered supplier for an
// offer on a subject of an obra, keep the PDFs and e-mails in the request's folder, and
// register the offers received: each coded SUBJECT-PRVnnn-NNN, NNN numbered per
// obra whatever the subject or supplier and never reused (rows are never
// deleted), and split across the obra's budget lines. Saving a request without
// a PDF or without an e-mail takes an explicit "save anyway", which leaves a
// flag. The técnico (admins and managers) approves one offer in Proyectos ›
// Compras: that makes its order, pending («Pedido en tramitación»), in the same
// transaction and once only; approving one never rejects the others, and a
// line already in another approved offer can't be approved twice. Cancelling
// that order gives the approval back. Nothing here is deleted. Staff only;
// viewers and the others read.
// ─────────────────────────────────────────────────────────────────────────────

const sumCents = (rows: { amountCents: number }[]) => rows.reduce((sum, r) => sum + r.amountCents, 0);

// ─── Files ───────────────────────────────────────────────────────────────────

type CheckedFile = {
  body: Blob;
  kind: SupplierQuoteFileKind;
  contentType: string;
  extension: string;
  filename: string;
};

/** OLE compound file (an Outlook .msg). */
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** A PDF, an .eml or an .msg, told by its name and its first bytes; ≤ 4 MB. */
async function checkFile(file: unknown): Promise<CheckedFile> {
  if (!(file instanceof Blob) || file.size === 0) fail("missing_file");
  if (file.size > MAX_DOCUMENT_BYTES) fail("file_too_large");
  const filename = uploadedName(file, "documento");
  const extension = filename.toLowerCase().split(".").pop() ?? "";
  const type = QUOTE_FILE_EXTENSIONS[extension];
  if (!type) fail("invalid_file_type");
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const ok =
    extension === "pdf"
      ? await isPdf(file)
      : extension === "msg"
        ? OLE_MAGIC.every((byte, i) => head[i] === byte)
        : // An .eml is text: its first bytes are a header line's ("Received:", "From:"…), never a binary file's.
          head.length > 0 &&
          head.every((byte) => byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte < 127));
  if (!ok) fail("invalid_file_type");
  return {
    body: file,
    kind: type.kind,
    contentType: type.contentType,
    extension,
    filename,
  };
}

async function checkFiles(files: unknown[]) {
  return Promise.all(files.map(checkFile));
}

const quoteFolder = (tenantId: string, projectId: string, quoteId: string) =>
  `${projectFolder(tenantId, projectId)}quotes/${quoteId}/`;

/** The files to store and the rows to insert for them, apart, so the rows go in the caller's transaction. */
async function prepareFiles(
  ctx: Ctx,
  projectId: string,
  quoteId: string,
  offerId: string | null,
  files: CheckedFile[],
) {
  const prepared = await Promise.all(
    files.map(async (file) => {
      const id = crypto.randomUUID();
      const pathname = `${quoteFolder(ctx.tenantId, projectId, quoteId)}${id}.${file.extension}`;
      const sha256 = await sha256Hex(file.body);
      return {
        store: { pathname, body: file.body, contentType: file.contentType },
        row: {
          id,
          tenantId: ctx.tenantId,
          quoteId,
          offerId,
          kind: file.kind,
          filename: file.filename,
          pathname,
          contentType: file.contentType,
          sizeBytes: file.body.size,
          sha256,
          uploadedById: ctx.userId,
        },
      };
    }),
  );
  return {
    stores: prepared.map((p) => p.store),
    rows: prepared.map((p) => p.row),
  };
}

// ─── Loading ─────────────────────────────────────────────────────────────────

/** Requests with their project and supplier; newest first; those of a deleted obra aside. */
async function loadQuotes(tenantId: string, where?: SQL) {
  const rows = await db
    .select({
      quote: supplierQuotes,
      projectRef: projects.ref,
      supplierName: subcontractors.legalName,
      supplierNumber: subcontractors.supplierNumber,
    })
    .from(supplierQuotes)
    .innerJoin(projects, eq(projects.id, supplierQuotes.projectId))
    .innerJoin(subcontractors, eq(subcontractors.id, supplierQuotes.subcontractorId))
    .where(and(eq(supplierQuotes.tenantId, tenantId), projectNotDeleted(), where))
    .orderBy(desc(supplierQuotes.requestedOn), desc(supplierQuotes.createdAt));
  const ids = rows.map((r) => r.quote.id);
  const [fileRows, offerRows] = await Promise.all([
    ids.length === 0
      ? []
      : db
          .select({
            quoteId: supplierQuoteFiles.quoteId,
            kind: supplierQuoteFiles.kind,
          })
          .from(supplierQuoteFiles)
          .where(and(eq(supplierQuoteFiles.tenantId, tenantId), inArray(supplierQuoteFiles.quoteId, ids))),
    ids.length === 0
      ? []
      : db
          .select({
            id: supplierOffers.id,
            quoteId: supplierOffers.quoteId,
            code: supplierOffers.code,
            status: supplierOffers.status,
            amountCents:
              sql<number>`(select coalesce(sum(l.amount_cents), 0) from ${supplierOfferLines} l where l.offer_id = ${supplierOffers.id})`.mapWith(
                Number,
              ),
          })
          .from(supplierOffers)
          .where(and(eq(supplierOffers.tenantId, tenantId), inArray(supplierOffers.quoteId, ids)))
          .orderBy(asc(supplierOffers.sequence)),
  ]);
  const files = groupBy(fileRows, (f) => f.quoteId);
  const offers = groupBy(offerRows, (o) => o.quoteId);
  return rows.map((row) => ({
    ...row,
    files: files.get(row.quote.id) ?? [],
    offers: offers.get(row.quote.id) ?? [],
  }));
}

type LoadedQuote = Awaited<ReturnType<typeof loadQuotes>>[number];

function toQuoteItem(loaded: LoadedQuote): SupplierQuoteListItem {
  const { quote } = loaded;
  return {
    id: quote.id,
    projectId: quote.projectId,
    projectRef: loaded.projectRef,
    subjectCode: quote.subjectCode,
    subject: quote.subject,
    kind: quote.kind,
    subcontractorId: quote.subcontractorId,
    supplierName: loaded.supplierName,
    supplierCode: supplierCodeOf(loaded.supplierNumber),
    requestedOn: quote.requestedOn,
    status: quote.status,
    incompleteDocs: quote.incompleteDocs,
    pdfs: loaded.files.filter((f) => f.kind === "pdf").length,
    emails: loaded.files.filter((f) => f.kind === "email").length,
    offers: loaded.offers.map(({ id, code, status, amountCents }) => ({
      id,
      code,
      status,
      amountCents,
    })),
    createdAt: quote.createdAt.toISOString(),
  };
}

type BudgetLines = Awaited<ReturnType<typeof contractLines>>;

/** Offers with their request, supplier, lines and order; `budget` labels the lines of one obra. */
export async function loadOffers(
  tenantId: string,
  where: SQL,
  budget?: BudgetLines,
): Promise<(SupplierOffer & { projectRef: string })[]> {
  const rows = await db
    .select({
      offer: supplierOffers,
      quote: supplierQuotes,
      projectRef: projects.ref,
      supplierName: subcontractors.legalName,
      orderNumber: purchaseOrders.number,
      orderStatus: purchaseOrders.status,
    })
    .from(supplierOffers)
    .innerJoin(supplierQuotes, eq(supplierQuotes.id, supplierOffers.quoteId))
    .innerJoin(projects, eq(projects.id, supplierOffers.projectId))
    .innerJoin(subcontractors, eq(subcontractors.id, supplierQuotes.subcontractorId))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, supplierOffers.orderId))
    .where(and(eq(supplierOffers.tenantId, tenantId), projectNotDeleted(), where))
    .orderBy(asc(projects.ref), asc(supplierOffers.sequence));
  const ids = rows.map((r) => r.offer.id);
  const [lineRows, names, warnings] = await Promise.all([
    ids.length === 0
      ? []
      : db
          .select()
          .from(supplierOfferLines)
          .where(and(eq(supplierOfferLines.tenantId, tenantId), inArray(supplierOfferLines.offerId, ids)))
          .orderBy(asc(supplierOfferLines.chapterCode)),
    userNamesById(
      tenantId,
      rows.map((r) => r.offer.approvedById),
    ),
    offerWarnings(tenantId, ids),
  ]);
  const lines = groupBy(lineRows, (l) => l.offerId);
  return rows.map(({ offer, quote, projectRef, supplierName, orderNumber, orderStatus }) => {
    const own = lines.get(offer.id) ?? [];
    return {
      id: offer.id,
      quoteId: offer.quoteId,
      projectId: offer.projectId,
      projectRef,
      code: offer.code,
      sequence: offer.sequence,
      receivedOn: offer.receivedOn,
      status: offer.status,
      amountCents: sumCents(own),
      notes: offer.notes,
      supplierName,
      subject: quote.subject,
      subjectCode: quote.subjectCode,
      kind: quote.kind,
      approvedBy: offer.approvedById ? (names.get(offer.approvedById) ?? null) : null,
      approvedAt: offer.approvedAt?.toISOString() ?? null,
      order:
        offer.orderId && orderNumber !== null && orderStatus !== null
          ? { id: offer.orderId, number: orderNumber, status: orderStatus }
          : null,
      lines: own.map((line) => {
        const item = budget?.get(line.lineageId);
        return {
          lineageId: line.lineageId,
          chapterCode: line.chapterCode,
          code: item?.code ?? null,
          description: item?.description ?? null,
          costCents: item?.amountCents ?? null,
          amountCents: line.amountCents,
        };
      }),
      warnings: warnings.get(offer.id) ?? 0,
    };
  });
}

/** The tenant's request, unless its obra was deleted; `not_found` otherwise. In `tx` with `lock`, locked. */
async function requireQuote(ctx: Ctx, quoteId: string, run: Tx | typeof db = db, lock = false) {
  const query = run
    .select()
    .from(supplierQuotes)
    .where(
      and(
        eq(supplierQuotes.id, quoteId),
        eq(supplierQuotes.tenantId, ctx.tenantId),
        inLiveProject(supplierQuotes.projectId),
      ),
    );
  const [quote] = lock ? await query.for("update") : await query;
  if (!quote) fail("not_found");
  return quote;
}

/** In `tx`: the tenant's request locked, unless its obra was deleted. */
const lockQuote = (tx: Tx, ctx: Ctx, quoteId: string) => requireQuote(ctx, quoteId, tx, true);

// ─── Reads ───────────────────────────────────────────────────────────────────

/** The tenant's requests (or an obra's), newest first. */
export async function listQuotes(ctx: Ctx, filters: { projectId?: string } = {}): Promise<TenantQuotes> {
  const loaded = await loadQuotes(
    ctx.tenantId,
    filters.projectId ? eq(supplierQuotes.projectId, filters.projectId) : undefined,
  );
  return { quotes: loaded.map(toQuoteItem) };
}

/** One request: its folder, its offers with their lines, and its history. */
export async function getQuote(ctx: Ctx, quoteId: string): Promise<SupplierQuoteDetail> {
  const [[loaded], fileRows, events, checks] = await Promise.all([
    loadQuotes(ctx.tenantId, eq(supplierQuotes.id, quoteId)),
    db
      .select({ file: supplierQuoteFiles, by: userName })
      .from(supplierQuoteFiles)
      .leftJoin(users, eq(users.id, supplierQuoteFiles.uploadedById))
      .where(and(eq(supplierQuoteFiles.quoteId, quoteId), eq(supplierQuoteFiles.tenantId, ctx.tenantId)))
      .orderBy(asc(supplierQuoteFiles.createdAt)),
    db
      .select({ event: supplierQuoteEvents, by: userName })
      .from(supplierQuoteEvents)
      .leftJoin(users, eq(users.id, supplierQuoteEvents.userId))
      .where(and(eq(supplierQuoteEvents.quoteId, quoteId), eq(supplierQuoteEvents.tenantId, ctx.tenantId)))
      .orderBy(desc(supplierQuoteEvents.createdAt))
      .limit(MAX_EVENTS),
    loadQuoteChecks(ctx.tenantId, quoteId),
  ]);
  if (!loaded) fail("not_found");
  const [budget, names] = await Promise.all([
    contractLines(ctx.tenantId, loaded.quote.projectId).catch(() => undefined),
    userNamesById(ctx.tenantId, [loaded.quote.createdById]),
  ]);
  const offers = await loadOffers(ctx.tenantId, eq(supplierOffers.quoteId, quoteId), budget);
  return {
    ...toQuoteItem(loaded),
    notes: loaded.quote.notes,
    createdBy: loaded.quote.createdById ? (names.get(loaded.quote.createdById) ?? null) : null,
    files: fileRows.map(({ file, by }) => ({
      id: file.id,
      offerId: file.offerId,
      kind: file.kind,
      filename: file.filename,
      sizeBytes: file.sizeBytes,
      uploadedBy: by,
      uploadedAt: file.createdAt.toISOString(),
    })),
    offers: offers.map(({ projectRef: _, ...offer }) => offer),
    events: events.map(({ event, by }) => ({
      id: event.id,
      action: event.action,
      detail: event.detail,
      note: event.note,
      by,
      at: event.createdAt.toISOString(),
    })),
    checks,
  };
}

/** The next offer number of the obra: one past every number it ever gave. */
async function nextSequence(run: Tx | typeof db, projectId: string) {
  const [row] = await run
    .select({
      next: sql<number>`coalesce(max(${supplierOffers.sequence}), 0) + 1`.mapWith(Number),
    })
    .from(supplierOffers)
    .where(eq(supplierOffers.projectId, projectId));
  return row?.next ?? 1;
}

/** What the new-request and new-offer forms offer for an obra. */
export async function getQuoteForm(ctx: Ctx, projectId: string): Promise<SupplierQuoteForm> {
  // The project's row once (it is the tenant's and not deleted, or nothing).
  const [[project], suppliers, { costChapters }, { contracts }, next] = await Promise.all([
    db
      .select({ id: projects.id, ref: projects.ref, address: projects.address })
      .from(projects)
      .where(projectInTenant(ctx.tenantId, projectId)),
    listQuoteSuppliers(ctx),
    loadBudget(ctx.tenantId, projectId),
    loadProjectOrders(ctx.tenantId, projectId),
    nextSequence(db, projectId),
  ]);
  if (!project) fail("project_not_found");
  return {
    project,
    suppliers,
    chapters: quoteChapters(costChapters),
    lines: [...linesOfContract(costChapters).values()]
      .filter((line) => line.chapterCode !== CONTINGENCY_CHAPTER)
      .map((line) => ({
        lineageId: line.lineageId,
        chapterCode: line.chapterCode,
        code: line.code,
        description: line.description,
        costCents: line.amountCents,
        contractedCents: contracts.get(line.lineageId)?.contractedCents ?? 0,
      })),
    nextSequence: next,
  };
}

/** The obra's offers (not cancelled ones), for the técnico's Proyectos › Compras. */
export async function listProjectOffers(ctx: Ctx, projectId: string): Promise<ProjectOffers> {
  const [, budget] = await Promise.all([
    requireProject(ctx.tenantId, projectId),
    contractLines(ctx.tenantId, projectId).catch(() => undefined),
  ]);
  const offers = await loadOffers(
    ctx.tenantId,
    and(eq(supplierOffers.projectId, projectId), ne(supplierOffers.status, "cancelled"))!,
    budget,
  );
  return { offers: offers.map(({ projectRef: _, ...offer }) => offer) };
}

/**
 * Administración's inbox in Pedidos, every obra: the approved offers whose order is still pending (to formalise),
 * the most recently approved first. Once an order is placed it leaves the inbox; it stays on its obra and request.
 */
export async function listApprovedOffers(ctx: Ctx): Promise<ApprovedOffers> {
  const offers = await loadOffers(
    ctx.tenantId,
    and(eq(supplierOffers.status, "approved"), eq(purchaseOrders.status, "pending"))!,
  );
  return { offers: offers.sort((a, b) => (b.approvedAt ?? "").localeCompare(a.approvedAt ?? "")) };
}

/**
 * The budget chapters a new request can be for, each with the subject code it gives: the fixed ones (the contingency
 * reserve aside: "03" → "EST") under the name the obra's contract gives them, then the options that contract
 * includes, whose code is their own ("OP1"). Without an obra, or before its contract, the fixed ones as the template
 * names them.
 */
export async function listQuoteChapters(ctx: Ctx, projectId?: string) {
  return quoteChapters(projectId ? (await loadBudget(ctx.tenantId, projectId)).costChapters : []);
}

function quoteChapters(contract: ContractChapters): SupplierQuoteForm["chapters"] {
  const names = new Map(contract.map((c) => [c.code, c.name]));
  return [
    ...TEMPLATE_CHAPTERS.flatMap(({ code, name }) => {
      const subjectCode = subjectCodeOfChapter(code);
      return subjectCode ? [{ code, name: names.get(code) ?? name, subjectCode }] : [];
    }),
    ...contract.filter((c) => c.kind === "option").map(({ code, name }) => ({ code, name, subjectCode: code })),
  ];
}

/** What a new request picks from, whether or not its obra is chosen yet: the suppliers and the chapters. */
export async function getNewQuoteChoices(ctx: Ctx, projectId?: string) {
  const [suppliers, chapters] = await Promise.all([listQuoteSuppliers(ctx), listQuoteChapters(ctx, projectId)]);
  return { suppliers, chapters };
}

/** The tenant's suppliers, for a new request's form, each with whether it only supplies material. */
export async function listQuoteSuppliers(ctx: Ctx): Promise<SupplierQuoteForm["suppliers"]> {
  const rows = await db
    .select({
      id: subcontractors.id,
      name: subcontractors.legalName,
      number: subcontractors.supplierNumber,
      suppliesOnly: subcontractors.suppliesOnly,
    })
    .from(subcontractors)
    .where(eq(subcontractors.tenantId, ctx.tenantId))
    .orderBy(asc(subcontractors.legalName));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    code: supplierCodeOf(s.number),
    suppliesOnly: s.suppliesOnly,
  }));
}

/** A file of the request's folder, to download. */
export async function openQuoteFile(ctx: Ctx, quoteId: string, fileId: string): Promise<StoredFile> {
  await requireQuote(ctx, quoteId);
  const file = await db.query.supplierQuoteFiles.findFirst({
    where: and(
      eq(supplierQuoteFiles.id, fileId),
      eq(supplierQuoteFiles.quoteId, quoteId),
      eq(supplierQuoteFiles.tenantId, ctx.tenantId),
    ),
  });
  if (!file) fail("not_found");
  return openStoredFile({
    filename: file.filename,
    contentType: file.contentType,
    sizeBytes: file.sizeBytes,
    pathname: file.pathname,
  });
}

// ─── Writes ──────────────────────────────────────────────────────────────────

/**
 * Body: { subcontractorId, chapterCode, subject, requestedOn, notes?, saveIncomplete?, idempotencyKey? }, and its
 * files (PDFs, .eml, .msg). The subject's code is the chapter's (`subjectCodeOfChapter`) and the kind what the
 * supplier is (`kindOfSupplier`); an older client's `subjectCode` (when it names no chapter) and `kind` are still
 * taken. Without a PDF or without an e-mail it is refused (`missing_documents`) unless `saveIncomplete`, and then
 * it is flagged. → { quoteId }
 */
export async function createQuote(ctx: Ctx, projectId: string, input: Record<string, unknown>, files: unknown[] = []) {
  requireAdministration(ctx);
  return idempotent<{ quoteId: string }>(ctx, "purchase.quote.create", { projectId }, { ...input, files }, (once) =>
    makeQuote(ctx, projectId, input, files, once),
  );
}

/** The subject code of a chapter of this obra a request can be for (`listQuoteChapters`), or `invalid_input`. */
async function chapterSubjectCode(ctx: Ctx, projectId: string, chapterCode: string) {
  return (
    subjectCodeOfChapter(chapterCode) ??
    (await listQuoteChapters(ctx, projectId)).find((c) => c.code === chapterCode)?.subjectCode ??
    fail("invalid_input")
  );
}

async function makeQuote(
  ctx: Ctx,
  projectId: string,
  input: Record<string, unknown>,
  files: unknown[],
  once: Once<{ quoteId: string }>,
) {
  await requireProject(ctx.tenantId, projectId);
  const { subcontractorId, kind: givenKind, chapterCode, subjectCode: typedCode, saveIncomplete, ...fields } = parse(
    newQuoteSchema,
    input,
  );
  const subjectCode =
    (chapterCode ? await chapterSubjectCode(ctx, projectId, chapterCode) : typedCode) ?? fail("missing_fields");
  const [kind, checked] = await Promise.all([requireSupplierKind(ctx, subcontractorId, givenKind), checkFiles(files)]);
  const complete = checked.some((f) => f.kind === "pdf") && checked.some((f) => f.kind === "email");
  if (!complete && !saveIncomplete) fail("missing_documents");
  const quoteId = crypto.randomUUID();
  const { stores, rows } = await prepareFiles(ctx, projectId, quoteId, null, checked);
  let result: { quoteId: string } | undefined;
  await storeFiles(stores, async () => {
    result = await db.transaction((tx) =>
      once(tx, async () => {
        await tx.insert(supplierQuotes).values({
          id: quoteId,
          tenantId: ctx.tenantId,
          projectId,
          subcontractorId,
          kind,
          subjectCode,
          ...fields,
          incompleteDocs: !complete,
          createdById: ctx.userId,
        });
        if (rows.length > 0) await tx.insert(supplierQuoteFiles).values(rows);
        await logQuoteEvent(tx, ctx, quoteId, null, "created", {
          files: rows.length,
          incompleteDocs: !complete,
        });
        return { quoteId };
      }),
    );
  });
  return result!;
}

/**
 * Adds files to the request's folder (or to one of its offers'). Nothing is ever replaced. A file already there
 * (by SHA-256, in the same folder) is not added twice: sent again, the same files add nothing. → { files: how many of
 * those sent are now there }
 */
export async function addQuoteFiles(ctx: Ctx, quoteId: string, files: unknown[], offerId?: string) {
  requireAdministration(ctx);
  if (files.length === 0) fail("missing_file");
  const quote = await requireQuote(ctx, quoteId);
  if (offerId) {
    const offer = await db.query.supplierOffers.findFirst({
      where: and(
        eq(supplierOffers.id, offerId),
        eq(supplierOffers.quoteId, quoteId),
        eq(supplierOffers.tenantId, ctx.tenantId),
      ),
    });
    if (!offer) fail("not_found");
  }
  const checked = await checkFiles(files);
  const { stores, rows } = await prepareFiles(ctx, quote.projectId, quoteId, offerId ?? null, checked);
  // The same file twice in one upload counts once, and is stored once.
  const distinct = rows.filter((row, i) => rows.findIndex((r) => r.sha256 === row.sha256) === i);
  const storing = stores.filter((f) => distinct.some((r) => r.pathname === f.pathname));
  await storeFiles(storing, async () => {
    const added = await db.transaction(async (tx) => {
      await lockQuote(tx, ctx, quoteId);
      const kept = await tx
        .select({ sha256: supplierQuoteFiles.sha256 })
        .from(supplierQuoteFiles)
        .where(
          and(
            eq(supplierQuoteFiles.quoteId, quoteId),
            offerId ? eq(supplierQuoteFiles.offerId, offerId) : isNull(supplierQuoteFiles.offerId),
            inArray(supplierQuoteFiles.sha256, distinct.map((r) => r.sha256)),
          ),
        );
      const there = new Set(kept.map((k) => k.sha256));
      const fresh = distinct.filter((r) => !there.has(r.sha256));
      if (fresh.length === 0) return fresh;
      await tx.insert(supplierQuoteFiles).values(fresh);
      await logQuoteEvent(tx, ctx, quoteId, offerId ?? null, "files_added", {
        names: fresh.map((r) => r.filename),
      });
      return fresh;
    });
    return new UnusedFiles(distinct.filter((r) => !added.includes(r)).map((r) => r.pathname));
  });
  return { files: distinct.length };
}

/**
 * Body: { receivedOn, lines: [{ lineageId, amountCents }], notes?, idempotencyKey? }, and its files. The request
 * must not be cancelled; the lines are the obra's budget lines, once each. The offer takes the obra's next number
 * and its code; the request becomes «Oferta recibida». → { offerId, code }
 */
export async function registerOffer(ctx: Ctx, quoteId: string, input: Record<string, unknown>, files: unknown[] = []) {
  requireAdministration(ctx);
  return idempotent<{ offerId: string; code: string }>(
    ctx,
    "purchase.offer.create",
    { quoteId },
    { ...input, files },
    (once) => makeOffer(ctx, quoteId, input, files, once),
  );
}

async function makeOffer(
  ctx: Ctx,
  quoteId: string,
  input: Record<string, unknown>,
  files: unknown[],
  once: Once<{ offerId: string; code: string }>,
) {
  const quote = await requireQuote(ctx, quoteId);
  if (quote.status === "cancelled") fail("invalid_state");
  const { receivedOn, lines: given, notes } = parse(newOfferSchema, input);
  const [contract, checked] = await Promise.all([contractLines(ctx.tenantId, quote.projectId), checkFiles(files)]);
  const lines = contractedLines(given, contract);
  const offerId = crypto.randomUUID();
  const { stores, rows } = await prepareFiles(ctx, quote.projectId, quoteId, offerId, checked);
  let result: { offerId: string; code: string } | undefined;
  await storeFiles(stores, async () => {
    result = await db.transaction((tx) =>
      once(tx, async () => {
        const locked = await lockQuote(tx, ctx, quoteId);
        if (locked.status === "cancelled") fail("invalid_state");
        const supplierNumber = (await ensureSupplierNumber(tx, ctx.tenantId, locked.subcontractorId)) ?? fail("unknown_supplier");
        // Two offers of an obra registered at once may take the same number: the later one tries the next.
        for (let attempt = 0; attempt < 5; attempt++) {
          const sequence = await nextSequence(tx, locked.projectId);
          const code = offerCode(locked.subjectCode, supplierNumber, sequence);
          const [row] = await tx
            .insert(supplierOffers)
            .values({
              id: offerId,
              tenantId: ctx.tenantId,
              projectId: locked.projectId,
              quoteId,
              sequence,
              code,
              receivedOn,
              notes,
              createdById: ctx.userId,
            })
            .onConflictDoNothing()
            .returning({ id: supplierOffers.id });
          if (!row) continue;
          await tx.insert(supplierOfferLines).values(
            lines.map((l) => ({
              tenantId: ctx.tenantId,
              offerId,
              lineageId: l.lineageId,
              chapterCode: l.chapterCode,
              amountCents: l.amountCents,
            })),
          );
          if (rows.length > 0) await tx.insert(supplierQuoteFiles).values(rows);
          if (locked.status === "pending")
            await tx.update(supplierQuotes).set({ status: "offer_received" }).where(eq(supplierQuotes.id, quoteId));
          await logQuoteEvent(tx, ctx, quoteId, offerId, "offer_registered", {
            code,
            amountCents: sumCents(lines),
            lines: lines.length,
            files: rows.length,
          });
          return { offerId, code };
        }
        throw new Error("Could not number the offer");
      }),
    );
  });
  return result!;
}

/** Body: { note? }: an offer not approved is cancelled; it keeps its code, which is never given again. → { offerId } */
export async function cancelOffer(ctx: Ctx, offerId: string, input: Record<string, unknown> = {}) {
  requireAdministration(ctx);
  await db.transaction(async (tx) => {
    const [offer] = await tx
      .select()
      .from(supplierOffers)
      .where(
        and(
          eq(supplierOffers.id, offerId),
          eq(supplierOffers.tenantId, ctx.tenantId),
          inLiveProject(supplierOffers.projectId),
        ),
      )
      .for("update");
    if (!offer) fail("not_found");
    if (offer.status !== "received") fail("invalid_state");
    const { note } = parse(cancelQuoteSchema, input);
    await tx.update(supplierOffers).set({ status: "cancelled" }).where(eq(supplierOffers.id, offerId));
    await logQuoteEvent(tx, ctx, offer.quoteId, offerId, "offer_cancelled", { code: offer.code }, note);
  });
  return { offerId };
}

/** Body: { note? }: a request with no offer received or approved (cancelled ones aside) is cancelled. → { quoteId } */
export async function cancelQuote(ctx: Ctx, quoteId: string, input: Record<string, unknown> = {}) {
  requireAdministration(ctx);
  await db.transaction(async (tx) => {
    const quote = await lockQuote(tx, ctx, quoteId);
    if (quote.status === "cancelled") fail("invalid_state");
    const [live] = await tx
      .select({ id: supplierOffers.id })
      .from(supplierOffers)
      .where(and(eq(supplierOffers.quoteId, quoteId), ne(supplierOffers.status, "cancelled")))
      .limit(1);
    if (live) fail("invalid_state");
    const { note } = parse(cancelQuoteSchema, input);
    await tx.update(supplierQuotes).set({ status: "cancelled" }).where(eq(supplierQuotes.id, quoteId));
    await logQuoteEvent(tx, ctx, quoteId, null, "cancelled", {}, note);
  });
  return { quoteId };
}

/**
 * The técnico approves the offer to contract (Proyectos › Compras): its order is made in the same transaction,
 * pending («Pedido en tramitación»), with the offer's lines (each contracted in full) and its supplier, for
 * Administración to formalise. Once only: an offer already approved answers with its order again. A line that
 * another approved offer covers can't be approved twice (`line_taken`). → { offerId, orderId, number }
 */
export async function approveOffer(ctx: Ctx, offerId: string) {
  requireTechnician(ctx);
  const [found] = await db
    .select({
      offer: supplierOffers,
      quote: supplierQuotes,
      orderNumber: purchaseOrders.number,
    })
    .from(supplierOffers)
    .innerJoin(supplierQuotes, eq(supplierQuotes.id, supplierOffers.quoteId))
    .leftJoin(purchaseOrders, eq(purchaseOrders.id, supplierOffers.orderId))
    .where(
      and(
        eq(supplierOffers.id, offerId),
        eq(supplierOffers.tenantId, ctx.tenantId),
        inLiveProject(supplierOffers.projectId),
      ),
    );
  if (!found) fail("not_found");
  const { offer, quote } = found;
  if (offer.status === "approved" && offer.orderId && found.orderNumber !== null) {
    return { offerId, orderId: offer.orderId, number: found.orderNumber };
  }
  if (offer.status !== "received") fail("offer_not_received");
  const lines = await db.select().from(supplierOfferLines).where(eq(supplierOfferLines.offerId, offerId));
  const order = await placeLinkedOrder(
    ctx,
    offer.projectId,
    {
      kind: quote.kind,
      subcontractorId: quote.subcontractorId,
      description: `${offer.code} · ${quote.subject}`.slice(0, 500),
      status: "pending",
      lines: lines.map((l) => ({
        lineageId: l.lineageId,
        amountCents: l.amountCents,
        closesLine: true,
      })),
    },
    async (tx, row) => {
      // One approval at a time per obra: two offers on the same line approved at once can't both pass the check below.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`offer-approval:${offer.projectId}`}))`);
      const [locked] = await tx.select().from(supplierOffers).where(eq(supplierOffers.id, offerId)).for("update");
      if (!locked || locked.status !== "received") fail("offer_not_received");
      // No line twice: another offer of the obra already approved on one of these lines.
      const taken = await tx
        .select({ id: supplierOffers.id })
        .from(supplierOffers)
        .innerJoin(supplierOfferLines, eq(supplierOfferLines.offerId, supplierOffers.id))
        .where(
          and(
            eq(supplierOffers.projectId, offer.projectId),
            eq(supplierOffers.status, "approved"),
            ne(supplierOffers.id, offerId),
            inArray(
              supplierOfferLines.lineageId,
              lines.map((l) => l.lineageId),
            ),
          ),
        )
        .limit(1);
      if (taken.length > 0) fail("line_taken");
      await tx
        .update(supplierOffers)
        .set({
          status: "approved",
          approvedById: ctx.userId,
          approvedAt: new Date(),
          orderId: row.id,
        })
        .where(eq(supplierOffers.id, offerId));
      await logQuoteEvent(tx, ctx, offer.quoteId, offerId, "offer_approved", {
        code: offer.code,
        orderId: row.id,
        number: row.number,
      });
      return { offerId, offerCode: offer.code };
    },
  );
  return { offerId, orderId: order.orderId, number: order.number };
}
