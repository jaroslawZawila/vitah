import {
  and,
  budgetGenerations,
  budgetLines,
  db,
  eq,
  inArray,
  projects,
  sql,
} from "@repo/db";
import { insertFramerRevision } from "../budget";
import { lockForFirstBudget, syncDraft } from "../budget-draft";
import type { GenerationOptions, GenerationRow } from "../budget-generations";
import type { CopyReview } from "../budget-review";
import { markChanged } from "../changes";
import { raiseStage } from "../obra-stage";
import { CoreError } from "../errors";
import { logWarn } from "../log";
import {
  ACTIVE_GENERATION_STATUSES,
  DEFAULT_MARGINS,
  lineAmountCents,
  type BudgetGenerationLogEntry,
  type BudgetInput,
} from "../contract";
import { budgetInputs } from "../documents";
import { inLiveProject } from "../project-client";
import { readStoredBytes } from "../project-files";
import { ClaudeError, deleteClaudeFile, MODELS, structuredCall, uploadFile, type CallContext, type ContentBlock } from "./claude";
import { COPY_PARTS, copyPart, documentCents, placedRows, readLines, statedTotal, toCopyDraftLines } from "./copy";
import { measurementText, parseBc3, parseBc3Budget, parseXlsx, parseXlsxBudget, type BudgetRow } from "./measurements";
import { chapterNotes, toDraftLines, toTexts, type DraftLine } from "./postprocess";
import { copyInstruction, copyPrompt, extractionPrompt, groupInstruction, groupPrompt, GROUPS, placementPrompt } from "./prompts";
import { ChapterLines, CopiedLines, CopyPlacement, ProjectExtraction } from "./schemas";

// ─── The generation pipeline ──────────────────────────────────────────────────
// The steps of features/budget/PROMPTS_IA.md §1, each a function the workflow
// (apps/web/workflows/generate-budget.ts) runs as a durable step. Each stores
// its result on the generation row and returns nothing big, so a retried step
// finds its work done and returns at once.
//   0 prepareInputs   PDFs and images → Claude's Files API; BC3/Excel → text
//   1 extractProject  Opus reads everything → the project's data and texts
//   2–5 generateGroup Sonnet writes chapters 01–05, 06–10, 11–15, 16–19
//   saveDraft         post-processing → Rev.0 (draft) with its 20 chapters
// With an existing budget among the inputs (CV-06), steps 2–5 copy it instead
// (copy.ts): a BC3 or an Excel whose columns read is parsed here and Sonnet
// only places each line in a FRAMER chapter, a quarter of the lines a step; a
// PDF (or an Excel that doesn't read) Sonnet transcribes, a group of chapters
// a step. The other inputs are then context for step 1 only.
// ─────────────────────────────────────────────────────────────────────────────

type InputFile = { documentId: string; kind: BudgetInput; title: string; fileId: string; type: "document" | "image" };

/** The existing budget to copy: its lines read here, or what the AI reads (its file, or its sheets as text). */
type Existing =
  | { title: string; rows: BudgetRow[]; total: number | null }
  | { title: string; fileId: string; type: InputFile["type"] }
  | { title: string; text: string };

type PipelineState = {
  inputs?: { files: InputFile[]; measurements: string; existing?: Existing };
  groups?: Record<string, ChapterLines>;
  /** Copy mode's steps 2–5, by index: placements of read rows, or the lines the AI read. */
  copied?: Record<string, CopyPlacement | CopiedLines>;
  /**
   * This run's uploads to Claude's Files API still there, by document id. Each run uploads its own (plans name the
   * client) and deletes them when it ends (`forgetInputFiles`); a retried step 0 reuses them.
   */
  uploads?: Record<string, string>;
};

/** The generation was cancelled: stop quietly. */
export class GenerationStopped extends Error {}

/** A failure no retry will fix; `code` is what the portal words for staff. */
export class GenerationFailed extends Error {
  constructor(readonly code: string, message = code) {
    super(message);
  }
}

const INPUT_LABELS: Record<BudgetInput, string> = {
  plans: "Planos",
  basic: "Proyecto básico",
  execution: "Proyecto de ejecución",
  measurements: "Mediciones",
  existing: "Presupuesto existente",
};

/**
 * The generation, unless it was cancelled; marks it running. `not_found` too
 * once its project is deleted: the run stops there, before its next step.
 */
async function load(generationId: string): Promise<GenerationRow & { state: PipelineState }> {
  const [row] = await db
    .update(budgetGenerations)
    .set({ status: sql`case when ${budgetGenerations.status} = 'queued' then 'running' else ${budgetGenerations.status} end` })
    .where(
      and(
        eq(budgetGenerations.id, generationId),
        inLiveProject(budgetGenerations.projectId),
      ),
    )
    .returning();
  if (!row) throw new GenerationFailed("not_found");
  if (row.status === "cancelled") throw new GenerationStopped();
  if (row.status !== "running") throw new GenerationFailed("not_running", `Generation is ${row.status}`);
  return row as GenerationRow & { state: PipelineState };
}

/** Appends a progress line (and sets `step`, at least). */
async function log(generationId: string, entry: Omit<BudgetGenerationLogEntry, "at">) {
  const line: BudgetGenerationLogEntry = { at: new Date().toISOString(), ...entry };
  await db
    .update(budgetGenerations)
    .set({
      log: sql`${budgetGenerations.log} || ${JSON.stringify([line])}::jsonb`,
      step: sql`greatest(${budgetGenerations.step}, ${entry.step})`,
    })
    .where(eq(budgetGenerations.id, generationId));
}

/** Stores one of steps 2–5's answers (or step 0's upload) under `state.<key>.<index>`, in one statement, so steps finishing at once don't overwrite each other. */
async function storePart(generationId: string, key: "groups" | "copied" | "uploads", index: number | string, value: unknown) {
  await db
    .update(budgetGenerations)
    .set({
      state: sql`jsonb_set(${budgetGenerations.state}, ${`{${key}}`}::text[], coalesce(${budgetGenerations.state}->${key}, '{}'::jsonb) || ${JSON.stringify({ [index]: value })}::jsonb)`,
    })
    .where(eq(budgetGenerations.id, generationId));
}

const callContext = (row: GenerationRow, purpose: string): CallContext => ({
  tenantId: row.tenantId,
  userId: row.createdById,
  projectId: row.projectId,
  generationId: row.id,
  purpose,
});

async function readBytes(pathname: string): Promise<Uint8Array> {
  const bytes = await readStoredBytes(pathname);
  if (!bytes) throw new GenerationFailed("missing_file", `Missing file ${pathname}`);
  return bytes;
}

/** A photo of a plan, at most 2000 px on its longest side, as JPEG. */
async function planImage(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp");
  const jpeg = await sharp(Buffer.from(bytes)).rotate().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return new Uint8Array(jpeg);
}

const fileBlock = (f: { fileId: string; type: InputFile["type"]; title: string }): ContentBlock =>
  f.type === "document"
    ? { type: "document", source: { type: "file", file_id: f.fileId }, title: f.title }
    : { type: "image", source: { type: "file", file_id: f.fileId } };

/** Step 1 reads this much of an existing budget sent as text at most: enough for the project's data, its lines are copied apart. */
const CONTEXT_CHARS = 60_000;

/** The existing budget as the prompts get it: its file, or its lines or sheets as text (descriptions cut). */
function existingBlock(existing: Existing, limit = Infinity): ContentBlock {
  if ("fileId" in existing) return fileBlock(existing);
  const body =
    "text" in existing
      ? existing.text
      : measurementText(
          existing.rows.map((row) => ({ ...row, description: row.description.replace(/\s+/g, " ").slice(0, 200) })),
          { prices: true },
        );
  const text = body.length > limit ? `${body.slice(0, limit)}\n…` : body;
  return { type: "text", text: `${existing.title}:\n${text}` };
}

/**
 * Whether steps 2–5 send a shared prefix (cached by the first, which then runs alone): all but the placing of a
 * read budget's lines, whose parts share nothing and run at once.
 */
const sharesPrefix = (inputs: NonNullable<PipelineState["inputs"]>) => !(inputs.existing && "rows" in inputs.existing);

/** Step 0. */
export async function prepareInputs(generationId: string): Promise<{ sharedPrefix: boolean }> {
  const row = await load(generationId);
  if (row.state.inputs) return { sharedPrefix: sharesPrefix(row.state.inputs) };
  await log(generationId, { step: 0, kind: "info", code: "reading" });
  const docs = await budgetInputs(row.tenantId, row.projectId, row.documentIds);
  if (docs.length === 0) throw new GenerationFailed("no_documents");

  const files: InputFile[] = [];
  const measurements: string[] = [];
  let existing: Existing | undefined;
  for (const doc of docs) {
    const kind = doc.budgetInput!;
    const title = `${INPUT_LABELS[kind]} · ${doc.title}`;
    const extension = (doc.filename ?? doc.pathname).toLowerCase().split(".").pop();
    const pdf = doc.contentType === "application/pdf";
    if (pdf || doc.contentType.startsWith("image/")) {
      // The run's own upload, kept as soon as it is made: a retry reuses it, the run's end deletes it.
      let fileId = row.state.uploads?.[doc.id];
      if (!fileId) {
        const bytes = await readBytes(doc.pathname);
        fileId = pdf
          ? await uploadFile(`${doc.title}.pdf`, bytes, "application/pdf")
          : await uploadFile(`${doc.title}.jpg`, await planImage(bytes), "image/jpeg");
        await storePart(generationId, "uploads", doc.id, fileId);
        // Cancelled meanwhile: the cancel may have read the uploads before this one, so it goes now.
        if (await cancelled(generationId)) {
          await forgetInputFiles(generationId);
          throw new GenerationStopped();
        }
      }
      const file: InputFile = { documentId: doc.id, kind, title, fileId, type: pdf ? "document" : "image" };
      files.push(file);
      if (kind === "existing") existing = { title, fileId, type: file.type };
    } else if (kind === "existing" && (extension === "bc3" || extension === "xlsx")) {
      const bytes = await readBytes(doc.pathname);
      const read = extension === "bc3" ? parseBc3Budget(bytes) : await parseXlsxBudget(bytes);
      existing = read ? { title, ...read } : { title, text: await parseXlsx(bytes) };
      if ("rows" in existing && existing.rows.length === 0) throw new GenerationFailed("empty_budget");
    } else if (extension === "bc3") {
      measurements.push(measurementText(parseBc3(await readBytes(doc.pathname))));
    } else if (extension === "xlsx") {
      measurements.push(await parseXlsx(await readBytes(doc.pathname)));
    }
  }
  const inputs = { files, measurements: measurements.join("\n\n"), existing };
  await db
    .update(budgetGenerations)
    .set({ state: sql`${budgetGenerations.state} || ${JSON.stringify({ inputs })}::jsonb` })
    .where(eq(budgetGenerations.id, generationId));
  await log(generationId, { step: 0, kind: "done", code: "read", params: { files: docs.length } });
  return { sharedPrefix: sharesPrefix(inputs) };
}

/** Step 1. */
export async function extractProject(generationId: string) {
  const row = await load(generationId);
  if (row.extracted) return;
  const inputs = row.state.inputs;
  if (!inputs) throw new GenerationFailed("not_prepared");
  await log(generationId, { step: 1, kind: "info", code: "analysing" });

  // Documents go before the instruction (Claude reads them first).
  const hasMeasurements = Boolean(inputs.measurements) || inputs.files.some((f) => f.kind === "measurements");
  const prompt = extractionPrompt(hasMeasurements, Boolean(inputs.existing));
  const content: ContentBlock[] = [
    ...inputs.files.map(fileBlock),
    ...(inputs.measurements ? [{ type: "text" as const, text: `MEDICIONES DEL PROYECTO:\n${inputs.measurements}` }] : []),
    // A budget's file is among the files; as text, the start of it.
    ...(inputs.existing && !("fileId" in inputs.existing) ? [existingBlock(inputs.existing, CONTEXT_CHARS)] : []),
    { type: "text", text: prompt.instruction },
  ];
  const extracted = await structuredCall(
    { model: MODELS.reader, system: prompt.system, content, schema: ProjectExtraction, effort: "high" },
    callContext(row, "budget.extract"),
  );
  await db.update(budgetGenerations).set({ extracted }).where(eq(budgetGenerations.id, generationId));
  await log(generationId, {
    step: 1,
    kind: "done",
    code: "analysed",
    params: { builtArea: extracted.datos.m2c, inconsistencies: extracted.incoherencias.length },
  });
}

/** Steps 2–5: one group of chapters (`index` 0–3), or in copy mode one part of the copy. */
export async function generateGroup(generationId: string, index: number) {
  const row = await load(generationId);
  const existing = row.state.inputs?.existing;
  if (existing) return copyPartOf(row, index, existing);
  if (row.state.groups?.[index]) return;
  const chapters = GROUPS[index];
  if (!chapters || !row.extracted) throw new GenerationFailed("not_prepared");
  const range = { from: chapters[0]!, to: chapters[chapters.length - 1]! };
  await log(generationId, { step: index + 2, kind: "info", code: "group", params: range });

  const { quality } = row.options as GenerationOptions;
  const prompt = groupPrompt(quality, row.extracted, row.state.inputs?.measurements ?? "");
  const result = await structuredCall(
    {
      model: MODELS.writer,
      system: prompt.system,
      // The shared part is cached: every group sends the same prefix.
      content: [
        { type: "text", text: prompt.shared, cache_control: { type: "ephemeral" } },
        { type: "text", text: groupInstruction(chapters) },
      ],
      schema: ChapterLines,
      effort: "medium",
    },
    callContext(row, `budget.group.${index}`),
  );
  const lines = toDraftLines(result, chapters);
  await storePart(generationId, "groups", index, result);
  const amountCents = lines.reduce((sum, l) => sum + lineAmountCents(l.quantity, l.unitPriceCents), 0);
  await log(generationId, { step: index + 2, kind: "done", code: "grouped", params: { ...range, lines: lines.length, amountCents } });
}

/**
 * Steps 2–5 in copy mode, part `index`: a quarter of the read lines placed in
 * FRAMER chapters, or a group of chapters' lines transcribed by the AI.
 */
async function copyPartOf(row: GenerationRow & { state: PipelineState }, index: number, existing: Existing) {
  if (row.state.copied?.[index]) return;
  if (index < 0 || index >= COPY_PARTS || !row.extracted) throw new GenerationFailed("not_prepared");
  const part = { part: index + 1, parts: COPY_PARTS };
  await log(row.id, { step: index + 2, kind: "info", code: "copying", params: part });

  let result: CopyPlacement | CopiedLines;
  let lines: { quantity: number | null; unitPrice: number | null }[];
  if ("rows" in existing) {
    const { start, items } = copyPart(existing.rows, index);
    if (items.length === 0) {
      result = { partidas: [] };
    } else {
      const prompt = placementPrompt(items, start);
      result = await structuredCall(
        { model: MODELS.writer, system: prompt.system, content: [{ type: "text", text: prompt.instruction }], schema: CopyPlacement, effort: "low" },
        callContext(row, `budget.place.${index}`),
      );
    }
    lines = items;
  } else {
    const prompt = copyPrompt();
    const read = await structuredCall(
      {
        model: MODELS.writer,
        system: prompt.system,
        // The document and the rules are cached: every part sends the same prefix.
        content: [
          existingBlock(existing),
          { type: "text", text: prompt.shared, cache_control: { type: "ephemeral" } },
          { type: "text", text: copyInstruction(GROUPS[index]!, index === GROUPS.length - 1) },
        ],
        schema: CopiedLines,
        effort: "medium",
      },
      callContext(row, `budget.copy.${index}`),
    );
    result = read;
    lines = read.partidas.map((p) => ({ quantity: p.med, unitPrice: p.pu }));
  }
  await storePart(row.id, "copied", index, result);
  const amountCents = lines.reduce((sum, l) => sum + documentCents(l.quantity, l.unitPrice), 0);
  await log(row.id, { step: index + 2, kind: "done", code: "copied", params: { ...part, lines: lines.length, amountCents } });
}

type NewLine = Omit<DraftLine, "source"> & { source: DraftLine["source"] | "manual"; lineageId: string };

/** Copy mode's lines, and what the review lists about them. */
function copiedDraft(existing: Existing, parts: Record<string, CopyPlacement | CopiedLines>): { lines: NewLine[]; review: CopyReview } {
  const answers = Array.from({ length: COPY_PARTS }, (_, i) => parts[i]);
  if (answers.some((a) => !a)) throw new GenerationFailed("not_prepared");
  const copied =
    "rows" in existing
      ? placedRows(existing.rows, answers as CopyPlacement[])
      : readLines(answers as CopiedLines[]);
  const total = "rows" in existing ? existing.total : statedTotal(answers as CopiedLines[]);
  // The draft starts at the default margins (insertFramerRevision): the prices come back to the document's at them.
  const drafted = toCopyDraftLines(copied, DEFAULT_MARGINS);
  if (drafted.length === 0) throw new GenerationFailed("empty_budget");
  const review: CopyReview = { documentCents: total === null ? null : Math.round(total * 100), copiedCents: 0, unmapped: {} };
  const lines = drafted.map(({ unmapped, sourceChapter, documentCents, ...line }): NewLine => {
    const lineageId = crypto.randomUUID();
    review.copiedCents += documentCents;
    if (unmapped) review.unmapped[lineageId] = sourceChapter;
    return { ...line, source: "manual", baseCode: null, lineageId };
  });
  return { lines, review };
}

/** Last step: the draft Rev.0. */
export async function saveDraft(generationId: string) {
  const row = await load(generationId);
  const extracted = row.extracted as ProjectExtraction | null;
  const existing = row.state.inputs?.existing;
  if (!extracted) throw new GenerationFailed("not_prepared");
  let lines: NewLine[];
  let copyReview: CopyReview | null = null;
  if (existing) {
    ({ lines, review: copyReview } = copiedDraft(existing, row.state.copied ?? {}));
  } else {
    const groups = row.state.groups ?? {};
    if (GROUPS.some((_, i) => !groups[i])) throw new GenerationFailed("not_prepared");
    lines = GROUPS.flatMap((group, i) => toDraftLines(groups[i]!, group)).map((line) => ({ ...line, lineageId: crypto.randomUUID() }));
  }
  const options = row.options as GenerationOptions;
  const texts = toTexts(extracted);
  const notes = chapterNotes(extracted);
  const area = (m2: number) => (m2 > 0 ? Math.round(m2 * 100) : null);

  const revisionId = await db.transaction(async (tx) => {
    await lockForFirstBudget(tx, row.projectId);
    const { revisionId, contingencyBp, chapterIds } = await insertFramerRevision(tx, row.tenantId, row.projectId, {
      reference: options.reference,
      number: 0,
      quality: options.quality,
      vatRateBp: options.vatRateBp,
      builtAreaCm2: area(extracted.datos.m2c),
      usefulAreaCm2: area(extracted.datos.m2u),
      texts,
      generationId,
      ...(copyReview ? { review: { done: [], copy: copyReview } } : {}),
    }, notes);
    const positions = new Map<string, number>();
    const values = lines.map(({ chapter, quantity, ...line }) => {
      const position = positions.get(chapter) ?? 0;
      positions.set(chapter, position + 1);
      return { ...line, tenantId: row.tenantId, chapterId: chapterIds.get(chapter)!, quantityMilli: Math.round(quantity * 1000), position };
    });
    if (values.length > 0) await tx.insert(budgetLines).values(values);
    await syncDraft(tx, revisionId, { tenantId: row.tenantId, contingencyBp });
    await tx
      .update(budgetGenerations)
      .set({ status: "succeeded", revisionId, step: 5 })
      .where(eq(budgetGenerations.id, generationId));
    return revisionId;
  });
  await log(generationId, { step: 5, kind: "done", code: "saved", params: { lines: lines.length } });
  // The app shows the new hitos.
  await markChanged(row.tenantId, row.projectId, ["obra"]);
  await raiseStage(row.tenantId, row.projectId);
  return { revisionId };
}

/**
 * However the run ended (its last step, or its cancel): deletes its uploads from Claude's Files API and forgets
 * them. Also for a deleted project or document: nothing of them stays there. Retried, it deletes what is left.
 */
export async function forgetInputFiles(generationId: string) {
  const [row] = await db
    .select({ state: budgetGenerations.state })
    .from(budgetGenerations)
    .where(eq(budgetGenerations.id, generationId));
  const uploads = Object.entries((row?.state as PipelineState | undefined)?.uploads ?? {});
  const results = await Promise.allSettled(uploads.map(([, fileId]) => deleteClaudeFile(fileId)));
  const deleted = uploads.filter((_, index) => results[index]!.status === "fulfilled").map(([documentId]) => documentId);
  if (deleted.length > 0) {
    await db
      .update(budgetGenerations)
      .set({
        state: sql`jsonb_set(${budgetGenerations.state}, '{uploads}', coalesce(${budgetGenerations.state}->'uploads', '{}'::jsonb) - array(select jsonb_array_elements_text(${JSON.stringify(deleted)}::jsonb)))`,
      })
      .where(eq(budgetGenerations.id, generationId));
  }
  const failed = results.find((result) => result.status === "rejected");
  if (failed) {
    logWarn("budget.uploads_not_deleted", failed.reason, { generationId, left: uploads.length - deleted.length });
    throw failed.reason;
  }
}

async function cancelled(generationId: string) {
  const [row] = await db
    .select({ status: budgetGenerations.status })
    .from(budgetGenerations)
    .where(eq(budgetGenerations.id, generationId));
  return row?.status === "cancelled";
}

/** Whether no retry can fix the error: the run ends there. */
export function isFinal(error: unknown) {
  return (
    error instanceof GenerationStopped ||
    error instanceof GenerationFailed ||
    error instanceof ClaudeError ||
    error instanceof CoreError
  );
}

/** Why a step failed, as the code the portal words (and a message for the log). */
export function failureOf(error: unknown): { code: string; message: string } {
  if (error instanceof GenerationFailed) return { code: error.code, message: error.message };
  if (error instanceof ClaudeError || error instanceof CoreError) return { code: error.code, message: error.message };
  return { code: "unexpected", message: error instanceof Error ? error.message : String(error) };
}

/** Records a failed generation (unless it was cancelled meanwhile). */
export async function failGeneration(generationId: string, code: string, message: string) {
  const [row] = await db
    .update(budgetGenerations)
    .set({ status: "failed", error: code })
    .where(and(eq(budgetGenerations.id, generationId), inArray(budgetGenerations.status, ACTIVE_GENERATION_STATUSES)))
    .returning({ step: budgetGenerations.step });
  if (row) await log(generationId, { step: row.step, kind: "error", code, params: { message: message.slice(0, 300) } });
}
