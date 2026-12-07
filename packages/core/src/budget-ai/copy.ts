import { lineAmountCents, MAX_CHAPTER_CODE } from "../contract";
import { formatDecimal, formatQuantity } from "../format";
import { MAX_DESCRIPTION, MAX_NOTE, MAX_QUANTITY, MAX_UNIT, MAX_UNIT_PRICE_CENTS } from "../inputs/budget";
import { unitCost, type Margins } from "../obra-calc";
import type { BudgetRow } from "./measurements";
import { framerChapter } from "./postprocess";
import { GROUPS } from "./prompts";
import type { CopiedLines, CopyPlacement } from "./schemas";

// ─── Copying an existing budget (CV-06) ───────────────────────────────────────
// Pure. When the inputs hold an existing budget, Rev.0 transcribes it instead
// of estimating: every line with the document's description, unit, quantity
// and price, placed in a FRAMER chapter 01–19 (chapter 20 stays computed).
// Nothing is invented: a line without quantity or price goes in at 0 with a
// note (the review lists it), one that fits no chapter goes to
// FALLBACK_CHAPTER (listed too). The document's prices are selling prices; the
// draft holds costs, so each becomes the cost whose price, with the draft's
// margins, comes back to it (`unitCost`), and the PEC matches the document
// within the cent rounding.
// ─────────────────────────────────────────────────────────────────────────────

/** The copy runs in as many parts as the estimate has groups (the workflow's steps 2–5). */
export const COPY_PARTS = GROUPS.length;

/** Where a line that fits no FRAMER chapter goes: 16 "Pinturas y varios". */
export const FALLBACK_CHAPTER = "16";

/** A line of the existing budget on its way to the draft: its FRAMER chapter, null when none fits. */
export type CopiedLine = {
  chapter: string | null;
  /** The document's chapter it was under. */
  sourceChapter: string;
  code: string;
  description: string;
  unit: string;
  quantity: number | null;
  /** The document's unit price (€, margins in), null when it gives none. */
  unitPrice: number | null;
  note: string;
};

/** A copied line as the draft stores it, at cost. */
export type CopyDraftLine = {
  chapter: string;
  code: string;
  description: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  note: string | null;
  /** No FRAMER chapter fits it: it is in FALLBACK_CHAPTER. */
  unmapped: boolean;
  sourceChapter: string;
  /** Its amount at the document's price, in cents. */
  documentCents: number;
};

/** A document line's amount at its own price, in cents, as the document gives it. */
export const documentCents = (quantity: number | null, unitPrice: number | null) =>
  lineAmountCents(Math.round((quantity ?? 0) * 1000) / 1000, Math.round((unitPrice ?? 0) * 100)) || 0;

/** Part `index` (0 to COPY_PARTS − 1) of `items`, cut in contiguous parts, and the index it starts at. */
export function copyPart<T>(items: T[], index: number) {
  const size = Math.ceil(items.length / COPY_PARTS);
  return { start: index * size, items: items.slice(index * size, (index + 1) * size) };
}

/**
 * Rows read without the AI, each in the chapter the AI placed it in: `placements[i]` answers for part `i`
 * (`copyPart`), by each row's number in `rows`; a number outside its part is ignored.
 */
export function placedRows(rows: BudgetRow[], placements: CopyPlacement[]): CopiedLine[] {
  const chapterOf = new Map<number, string | null>();
  placements.forEach(({ partidas }, i) => {
    const { start, items } = copyPart(rows, i);
    for (const { n, cap } of partidas) {
      if (n >= start && n < start + items.length && !chapterOf.has(n)) chapterOf.set(n, framerChapter(cap));
    }
  });
  return rows.map((row, n) => ({ ...row, sourceChapter: row.chapter, chapter: chapterOf.get(n) ?? null, note: "" }));
}

/**
 * The lines the AI read, group by group (each asked for its group's chapters, the last also for the lines that
 * fit none). Each group reads the whole document, so a group may give a line of another's chapters: it is kept
 * (else a line two groups each placed in the other's chapters would be lost), and a line an earlier group already
 * gave (same code, text, chapter in the document, quantity and price) is left out, so it is copied once. Within a
 * group, two equal lines are two lines.
 */
export function readLines(groups: CopiedLines[]): CopiedLine[] {
  const earlier = new Set<string>();
  const lines: CopiedLine[] = [];
  for (const group of groups) {
    const mine = new Set<string>();
    for (const p of group.partidas) {
      const key = [p.cod.trim(), p.desc.trim(), p.capDocumento.trim(), p.med, p.pu].join("|");
      if (earlier.has(key)) continue;
      mine.add(key);
      lines.push({
        chapter: framerChapter(p.cap),
        sourceChapter: p.capDocumento.trim(),
        code: p.cod,
        description: p.desc,
        unit: p.ud,
        quantity: p.med,
        unitPrice: p.pu,
        note: p.nota,
      });
    }
    for (const key of mine) earlier.add(key);
  }
  return lines;
}

/** The total a document states (the largest the groups read, in €), null when none does. */
export const statedTotal = (groups: CopiedLines[]) => {
  const total = Math.max(0, ...groups.map((g) => g.total));
  return total > 0 ? total : null;
};

/** A figure as stored, or null when the document gives none, a negative one or one out of bounds. */
const within = (value: number | null, max: number) => (value !== null && Number.isFinite(value) && value > 0 && value <= max ? value : null);

/**
 * The copied lines as the draft's (in their order; a line without a
 * description is no line), at cost with `margins`. A missing or impossible
 * figure goes in at 0 with a note saying what the document gave.
 */
export function toCopyDraftLines(lines: CopiedLine[], margins: Margins): CopyDraftLine[] {
  const numbers = new Map<string, number>();
  const out: CopyDraftLine[] = [];
  for (const line of lines) {
    const description = line.description.trim().slice(0, MAX_DESCRIPTION);
    if (!description) continue;
    const chapter = line.chapter ?? FALLBACK_CHAPTER;
    const number = (numbers.get(chapter) ?? 0) + 1;
    numbers.set(chapter, number);
    const quantity = within(line.quantity === null ? null : Math.round(line.quantity * 1000) / 1000, MAX_QUANTITY);
    const priceCents = within(line.unitPrice === null ? null : Math.round(line.unitPrice * 100), MAX_UNIT_PRICE_CENTS);
    const notes = [line.note.trim()];
    if (quantity === null) notes.push(line.quantity ? `Medición del documento: ${formatQuantity(line.quantity, "es")}.` : "El documento no da la medición.");
    if (priceCents === null) notes.push(line.unitPrice ? `Precio del documento: ${formatDecimal(line.unitPrice, "es")} €.` : "El documento no da el precio.");
    out.push({
      chapter,
      code: (line.code.trim() || `${chapter}.${String(number).padStart(2, "0")}`).slice(0, MAX_CHAPTER_CODE),
      description,
      unit: (line.unit.trim() || "ud").slice(0, MAX_UNIT),
      quantity: quantity ?? 0,
      unitPriceCents: priceCents === null ? 0 : unitCost(priceCents, margins),
      note: notes.filter(Boolean).join(" ").slice(0, MAX_NOTE) || null,
      unmapped: line.chapter === null,
      sourceChapter: line.sourceChapter.trim(),
      documentCents: documentCents(line.quantity, line.unitPrice),
    });
  }
  return out;
}
