import { db, sql } from "@repo/db";
import { linesPriceSql } from "./obra-data";
import { BUDGET_MODEL, checkKey, CONTINGENCY_CHAPTER, type BudgetChapter, type BudgetCheck, type BudgetTexts } from "./contract";

// ─── Budget review ────────────────────────────────────────────────────────────
// The "Antes de emitir" checklist: what the AI flagged (inconsistencies and
// assumptions), the lines it priced outside the price base, and chapters whose
// €/m² (at their price, margins in) is far from the tenant's other budgets. A
// draft copied from an existing budget (CV-06) adds the document's total
// against the draft's, and its lines that fit no FRAMER chapter or that have
// no quantity or price.
// Computed on every read; only which items staff ticked is stored
// (`budget_revisions.review.done`), and for a copied draft what the copy
// can't show later (`review.copy`).
// ─────────────────────────────────────────────────────────────────────────────

/** A chapter this far from the average (35 %) is worth a second look. */
const RATIO_TOLERANCE = 0.35;

/**
 * What a draft copied from an existing budget keeps for its review, written
 * with it (`saveDraft`): the total the document states and its lines' sum at
 * its prices (cents), and the copied lines (by lineage) that fit no chapter,
 * with their chapter in the document.
 */
export type CopyReview = {
  documentCents: number | null;
  copiedCents: number;
  unmapped: Record<string, string>;
};

/** `budget_revisions.review`: the ticked keys, and a copied draft's `copy`. */
export type StoredReview = { done: string[]; copy?: CopyReview };

/** The ticked keys of a stored `review`. */
export function reviewedKeys(stored: unknown): Set<string> {
  const done = (stored as { done?: unknown } | null)?.done;
  return new Set(Array.isArray(done) ? done.filter((key): key is string => typeof key === "string") : []);
}

/** A stored `review`'s copy part, if the draft was copied from an existing budget. */
export const copyReviewOf = (stored: unknown): CopyReview | null => (stored as Partial<StoredReview> | null)?.copy ?? null;

export function computeChecks(input: {
  texts: BudgetTexts;
  chapters: BudgetChapter[];
  ratios: Record<string, number>;
  done: Set<string>;
  copy?: CopyReview | null;
}): BudgetCheck[] {
  const { texts, chapters, ratios, done, copy } = input;
  const checks: BudgetCheck[] = [];
  const check = (item: Omit<BudgetCheck, "done">) => checks.push({ ...item, done: done.has(item.key) });
  if (copy) {
    const draftCents = chapters.filter((c) => c.code !== CONTINGENCY_CHAPTER).reduce((sum, c) => sum + c.priceCents, 0);
    const { documentCents, copiedCents } = copy;
    check({ key: checkKey.total, kind: "total", title: "", detail: "", ref: null, chapterCode: null, documentCents, copiedCents, draftCents });
  }
  for (const item of texts.annex) {
    if (item.kind === "note") continue;
    check({ key: checkKey.annex(item.id), kind: item.kind, title: item.title, detail: item.text, ref: null, chapterCode: null });
  }
  for (const chapter of chapters) {
    for (const line of chapter.lines) {
      const about = { title: `${line.code} ${line.description}`, ref: line.code, chapterCode: chapter.code };
      if (line.source === "estimated") check({ key: checkKey.line(line.lineageId), kind: "estimated", detail: line.note ?? "", ...about });
      if (!copy || chapter.code === CONTINGENCY_CHAPTER) continue;
      const source = copy.unmapped[line.lineageId];
      if (source !== undefined) check({ key: checkKey.unmapped(line.lineageId), kind: "unmapped", detail: source, ...about });
      // As the line is now: once staff give it both, it is off the list.
      if (line.quantity === 0 || line.unitPriceCents === 0) {
        check({ key: checkKey.incomplete(line.lineageId), kind: "incomplete", detail: line.note ?? "", ...about });
      }
    }
  }
  // €/m² at price (null without a built area).
  for (const { code, name, priceCents, perM2Cents } of chapters) {
    const averageCents = ratios[code];
    if (code === CONTINGENCY_CHAPTER || !averageCents || priceCents === 0 || perM2Cents === null) continue;
    if (Math.abs(perM2Cents / averageCents - 1) <= RATIO_TOLERANCE) continue;
    check({ key: checkKey.ratio(code), kind: "ratio", title: `${code} ${name}`, detail: "", ref: code, chapterCode: code, perM2Cents, averageCents });
  }
  return checks;
}

/**
 * The tenant's average €/m² built per chapter code (cents), over the issued
 * and accepted FRAMER budgets of its other projects (deleted ones aside). At price, margins in, so
 * budgets priced at cost and older ones (margins inside the unit prices, 0 %
 * on top) compare alike.
 */
export async function tenantRatios(tenantId: string, projectId: string): Promise<Record<string, number>> {
  return (await tenantRatiosByProject(tenantId))(projectId);
}

/**
 * `tenantRatios` for any of the tenant's projects from one query: each
 * project's chapters summed apart, then left out of its own averages.
 */
export async function tenantRatiosByProject(tenantId: string): Promise<(projectId: string) => Record<string, number>> {
  const rows = (await db.execute(sql`
    select project_id, code, sum(total * 100.0 / area) as sum, count(*)::int as count
    from (
      select budget_revisions.project_id, budget_chapters.code, budget_revisions.built_area_cm2 as area, ${linesPriceSql()} as total
      from budget_lines
      join budget_chapters on budget_chapters.id = budget_lines.chapter_id
      join budget_revisions on budget_revisions.id = budget_chapters.revision_id
      join projects on projects.id = budget_revisions.project_id and projects.deleted_at is null
      where budget_revisions.tenant_id = ${tenantId}
        and budget_revisions.model = ${BUDGET_MODEL}
        and budget_revisions.status in ('issued', 'accepted')
        and budget_revisions.built_area_cm2 > 0
        and budget_chapters.kind = 'chapter'
      group by budget_chapters.id, budget_chapters.code, budget_revisions.project_id, budget_revisions.built_area_cm2
    ) as chapters
    group by project_id, code
  `)) as unknown as { project_id: string; code: string; sum: string; count: number }[];
  return (projectId) => {
    const codes = new Map<string, { sum: number; count: number }>();
    for (const row of rows) {
      if (row.project_id === projectId) continue;
      const code = codes.get(row.code) ?? { sum: 0, count: 0 };
      codes.set(row.code, { sum: code.sum + Number(row.sum), count: code.count + Number(row.count) });
    }
    return Object.fromEntries([...codes].map(([code, { sum, count }]) => [code, Math.round(sum / count)]));
  };
}
