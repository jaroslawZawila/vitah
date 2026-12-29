import type {
  BudgetChapter,
  BudgetLine,
  BudgetOption,
  BudgetRevision,
  Hito,
  HitoSalesState,
  HitoStatus,
  MobilePhase,
  ObraStage,
  ObraTerm,
  ProgressStatus,
  StageEvidence,
} from "./contract";
import { CONTINGENCY_CHAPTER, EXECUTION_STAGE, STAGE_HITOS, lineAmountCents } from "./contract";

// ─── Obra arithmetic ─────────────────────────────────────────────────────────
// Pure functions behind the budget, hitos and obra services: progress, dates
// and the app's phases. No database.
// ─────────────────────────────────────────────────────────────────────────────

const PAYMENT_TERM_BUSINESS_DAYS = 5;

/** When a hito's payment falls due: 5 business days after its invoice. */
export const paymentDueOn = (from: string) => addBusinessDays(from, PAYMENT_TERM_BUSINESS_DAYS);

/** When a hito falls due: counted from its invoice; null without one. */
export const hitoDueOn = (hito: { invoicedOn: string | null }) => (hito.invoicedOn ? paymentDueOn(hito.invoicedOn) : null);

const DAY_MS = 24 * 60 * 60 * 1000;
const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Today's calendar date in Spain, YYYY-MM-DD. */
export function todayInSpain(now = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return now.toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
}

/** `date` plus `days` calendar days. */
export const addDays = (date: string, days: number) => toDate(toTime(date) + days * DAY_MS);

/** `date` plus `days` Monday–Friday days (bank holidays are not known). */
export function addBusinessDays(date: string, days: number): string {
  let time = toTime(date);
  for (let left = days; left > 0; ) {
    time += DAY_MS;
    const weekday = new Date(time).getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return toDate(time);
}

/** `part` of `whole` in basis points, rounded. */
export const shareBp = (part: number, whole: number) =>
  whole > 0 ? Math.round((part * 10_000) / whole) : 0;

/** Rounds half away from zero, as SQL's `round` does, so a negative amount mirrors its positive (+ 0 turns −0 into 0). */
export const roundHalfAway = (value: number) => Math.sign(value) * Math.round(Math.abs(value)) + 0;

/** `bp` basis points of `cents`, rounded to the cent. */
export const ofBp = (cents: number, bp: number) => Math.round((cents * bp) / 10_000);

/** Cents per m² of an area stored in cm² (hundredths of m²); null without an area. */
export const perM2Cents = (cents: number, areaCm2: number | null) =>
  areaCm2 ? Math.round((cents * 100) / areaCm2) : null;

// ─── Margins ─────────────────────────────────────────────────────────────────
// Budget lines are priced at cost; the client pays the cost plus gastos
// asociados and beneficio industrial, both a share of the selling price without
// VAT (FRAMER's "Cálculo de gastos operativos y beneficio industrial": 75 % cost,
// 16 % gastos, 9 % beneficio): price = cost ÷ (1 − gastos − beneficio). Both go
// into each unit price, to the cent, so every priced line is its quantity × its
// unit price and chapters and the PEC are plain sums (`linesPriceSql` in
// obra-data.ts is the same in SQL). Only the portal's budget shows the margins
// apart; the PDFs, obra, hitos and the app see the priced lines.

/** Gastos asociados (overhead) and beneficio industrial (profit), each in bp of the selling price. */
export type Margins = { overheadBp: number; profitBp: number };

/** What is left of the price for the cost, in bp: 10 000 − gastos − beneficio. */
const costShareBp = ({ overheadBp, profitBp }: Margins) => 10_000 - overheadBp - profitBp;

/** A unit cost with both margins in, to the cent. */
export const unitPrice = (unitCostCents: number, margins: Margins) =>
  roundHalfAway((unitCostCents * 10_000) / costShareBp(margins));

/** The unit cost whose price, with the margins in, comes back to `unitPriceCents` (or as near as the cent allows). */
export function unitCost(unitPriceCents: number, margins: Margins) {
  const guess = roundHalfAway((unitPriceCents * costShareBp(margins)) / 10_000);
  const off = (cost: number) => Math.abs(unitPrice(cost, margins) - unitPriceCents);
  return [guess, guess - 1, guess + 1].reduce((best, cost) => (off(cost) < off(best) ? cost : best));
}

/** Lines at the client's price: each unit price with the margins in, its amount recomputed. */
export function priceLines<L extends { quantity: number; unitPriceCents: number; amountCents: number }>(lines: L[], margins: Margins): L[] {
  return lines.map((line) => {
    const unitPriceCents = unitPrice(line.unitPriceCents, margins);
    return { ...line, unitPriceCents, amountCents: lineAmountCents(line.quantity, unitPriceCents) };
  });
}

/** Chapters (or options) with their price: the sum of their priced lines. */
export function withPrices<C extends { lines: BudgetLine[] }>(chapters: C[], margins: Margins): (C & { priceCents: number })[] {
  return chapters.map((c) => ({ ...c, priceCents: priceLines(c.lines, margins).reduce((sum, l) => sum + l.amountCents, 0) }));
}

/**
 * What the margins came to on `costCents` priced at `priceCents`: gastos and beneficio each exactly its % of the
 * price, and the rounding of the unit prices to the cent apart (price − cost − gastos − beneficio, a few euros at
 * most), so neither margin carries it.
 */
export function marginsOn(costCents: number, priceCents: number, { overheadBp, profitBp }: Margins) {
  const overheadCents = ofBp(priceCents, overheadBp);
  const profitCents = ofBp(priceCents, profitBp);
  return { overheadCents, profitCents, roundingCents: priceCents - costCents - overheadCents - profitCents };
}

/** A revision at the client's prices: each chapter and option at its price, its lines priced. */
export function forClient(revision: BudgetRevision): BudgetRevision {
  const price = <C extends BudgetChapter | BudgetOption>(c: C): C => ({ ...c, totalCents: c.priceCents, lines: priceLines(c.lines, revision) });
  return { ...revision, chapters: revision.chapters.map(price), options: revision.options.map(price) };
}

export type Progress = {
  totalCents: number;
  executedCents: number;
  progressPct: number;
  status: ProgressStatus;
};

/**
 * Progress of lines weighted by their amounts. The % is rounded, but only
 * reads 100 once every line is done (and 0 only with nothing done).
 */
export function progressOf(lines: { amountCents: number; executedPct: number }[]): Progress {
  return progressOfTotals(lineTotals(lines));
}

/**
 * What `progressOf` reads of its lines, summed. Sums of different lines add up
 * (`addTotals`), so the project list can take them per chapter from SQL
 * (`loadObraSummaries` in obra-data.ts) and get the same progress.
 */
export type LineTotals = {
  lines: number;
  /** Lines of works: amount ≥ 0. */
  worksLines: number;
  /** Works lines at 100 % / above 0 %. */
  worksDone: number;
  worksStarted: number;
  worksCents: number;
  /** Each works line's amount × its %, rounded per line. */
  worksExecutedCents: number;
  /** The negative lines' sum. */
  deductedCents: number;
};

export const NO_LINES: LineTotals = { lines: 0, worksLines: 0, worksDone: 0, worksStarted: 0, worksCents: 0, worksExecutedCents: 0, deductedCents: 0 };

export function lineTotals(lines: { amountCents: number; executedPct: number }[]): LineTotals {
  // A negative line (a chosen deduction: works the owner does) isn't built:
  // the progress is that of the works, and the deduction is applied to the
  // money executed in step with them.
  const totals = { ...NO_LINES, lines: lines.length };
  for (const line of lines) {
    if (line.amountCents < 0) {
      totals.deductedCents += line.amountCents;
      continue;
    }
    totals.worksLines++;
    if (line.executedPct === 100) totals.worksDone++;
    if (line.executedPct > 0) totals.worksStarted++;
    totals.worksCents += line.amountCents;
    totals.worksExecutedCents += Math.round((line.amountCents * line.executedPct) / 100);
  }
  return totals;
}

export function addTotals(a: LineTotals, b: LineTotals): LineTotals {
  return {
    lines: a.lines + b.lines,
    worksLines: a.worksLines + b.worksLines,
    worksDone: a.worksDone + b.worksDone,
    worksStarted: a.worksStarted + b.worksStarted,
    worksCents: a.worksCents + b.worksCents,
    worksExecutedCents: a.worksExecutedCents + b.worksExecutedCents,
    deductedCents: a.deductedCents + b.deductedCents,
  };
}

/** The same lines with every one at 100 % (a chapter recorded as finished: `loadObra`). */
export const allDone = (t: LineTotals): LineTotals => ({
  ...t,
  worksDone: t.worksLines,
  worksStarted: t.worksLines,
  worksExecutedCents: t.worksCents,
});

export function progressOfTotals(t: LineTotals): Progress {
  const share = t.worksCents > 0 ? t.worksExecutedCents / t.worksCents : t.worksLines > 0 ? 0 : 1;
  const done = t.lines > 0 && t.worksDone === t.worksLines;
  const started = t.worksStarted > 0;
  const rounded = Math.round(share * 100);
  const progressPct = done ? 100 : started ? Math.min(99, Math.max(1, rounded)) : 0;
  const status: ProgressStatus = done ? "done" : started ? "active" : "pending";
  return {
    totalCents: t.worksCents + t.deductedCents,
    executedCents: t.worksExecutedCents + Math.round(t.deductedCents * share),
    progressPct,
    status,
  };
}

/** Where the works stand against their dates. */
export function obraTerm(startDate: string, completionDate: string, today: string): ObraTerm {
  const start = toTime(startDate);
  const end = toTime(completionDate);
  const now = toTime(today);
  const week = now < start ? 0 : Math.floor((now - start) / (7 * DAY_MS)) + 1;
  const totalWeeks = Math.max(1, Math.ceil((end - start) / (7 * DAY_MS)));
  const lateDays = Math.max(0, Math.round((now - end) / DAY_MS));
  return { startDate, completionDate, week, totalWeeks, lateDays };
}

/**
 * A hito's place in the payment pipeline (see `HitoStatus`). `readyPct` is its
 * chapters' progress, which reads 100 only once every line is done; `requested`,
 * the técnico marked it «Hito alcanzado y facturar» (all a hito without chapters
 * has to say it is reached).
 */
export function hitoStatus(hito: {
  chapterCount: number;
  readyPct: number;
  requested: boolean;
  invoicedOn: string | null;
  paidOn: string | null;
}): HitoStatus {
  if (hito.paidOn) return "paid";
  if (hito.invoicedOn) return "invoiced";
  if (hito.requested || (hito.chapterCount > 0 && hito.readyPct === 100)) return "ready";
  return hito.readyPct > 0 ? "active" : "pending";
}

/**
 * A hito's place in Ventas: «Pago realizado» once collected in full, «Factura emitida» once its invoice is
 * registered (partly collected too), «Hito alcanzado y facturar» while it waits on the list to invoice, else
 * «Pendiente».
 */
export function hitoSalesState(hito: { requested: boolean; invoicedOn: string | null; paidOn: string | null }): HitoSalesState {
  if (hito.paidOn) return "paid";
  if (hito.invoicedOn) return "invoiced";
  return hito.requested ? "requested" : "pending";
}

/** Its payments' part without VAT: what a collection of `collectedCents` (with VAT) pays of `amountCents`. */
export function collectedBase(hito: { amountCents: number; totalCents: number; collectedCents: number; paidOn: string | null }) {
  if (hito.paidOn) return hito.amountCents;
  if (hito.totalCents <= 0) return 0;
  return Math.min(hito.amountCents, Math.round((hito.collectedCents * hito.amountCents) / hito.totalCents));
}

/** What a hito still owes, without VAT. */
export const balanceBase = (hito: Parameters<typeof collectedBase>[0]) => hito.amountCents - collectedBase(hito);

/** Photo ids and upload times, grouped by the chapter they show. */
export type PhotosByChapter = Map<string, { id: string; createdAt: number }[]>;

const PHASE_PHOTOS = 3;

/**
 * The day a hito's last chapter ended; null while one of them has no end recorded (built by its lines' % alone).
 * Chapter 20, the contingency, is never recorded.
 */
function lastEnd(hito: Hito, ended: ReadonlyMap<string, string>) {
  const ends = hito.chapters.filter((c) => c.code !== CONTINGENCY_CHAPTER).map((c) => ended.get(c.code));
  return ends.every((end) => end !== undefined) ? (ends.sort().at(-1) ?? null) : null;
}

/**
 * The app's phases: the hitos before the first one with chapters (contract,
 * engineering, licence) make one pre-construction phase; each other hito is a
 * phase of its own.
 */
export function buildPhases(
  stage: ObraStage,
  hitos: Hito[],
  photos: PhotosByChapter,
  /** The approved Planning baseline's dates by chapter code, if any. */
  plan: ReadonlyMap<string, { end: string }> | null = null,
  /** The day each finished chapter really ended, by code. */
  ended: ReadonlyMap<string, string> = new Map(),
): MobilePhase[] {
  const firstWorks = hitos.findIndex((h) => h.chapters.length > 0);
  const leading = firstWorks === -1 ? hitos : hitos.slice(0, firstWorks);
  const phases: MobilePhase[] = [];

  if (leading.length > 0) {
    const paid = leading.filter((h) => h.paidOn);
    const done = stage >= EXECUTION_STAGE || paid.length === leading.length;
    const finished = leading.map((h) => h.paidOn ?? h.actaSignedOn).filter((d) => d !== null);
    phases.push({
      key: "pre",
      name: null,
      status: done ? "done" : "active",
      progressPct: done ? 100 : Math.round((paid.length * 100) / leading.length),
      finishedOn: done && finished.length > 0 ? finished.sort().at(-1)! : null,
      plannedEnd: null,
      hitoIds: leading.map((h) => h.id),
      chapters: [],
      checks: [],
      photoIds: [],
      photoCount: 0,
    });
  }

  for (const hito of hitos.slice(leading.length)) {
    const chapterPhotos = hito.chapters
      .flatMap((c) => photos.get(c.code) ?? [])
      .sort((a, b) => b.createdAt - a.createdAt);
    // A hito without chapters is done once it is reached (the técnico marked it, or it is invoiced).
    const done =
      hito.chapters.length > 0 ? hito.readyPct === 100 : hito.status !== "pending" && hito.status !== "active";
    phases.push({
      key: hito.code,
      name: hito.name,
      status: done ? "done" : hito.readyPct > 0 || hito.status === "active" ? "active" : "pending",
      progressPct: hito.readyPct,
      finishedOn: done ? (hito.actaSignedOn ?? lastEnd(hito, ended) ?? hito.paidOn) : null,
      // Its last chapter's planned end (a chapter the plan leaves out, like 20, has none).
      plannedEnd: hito.chapters.flatMap((c) => plan?.get(c.code)?.end ?? []).sort().at(-1) ?? null,
      hitoIds: [hito.id],
      chapters: hito.chapters,
      // The conditions for the acta are no longer kept (2026-12-29): installed apps then show none.
      checks: [],
      photoIds: chapterPhotos.slice(0, PHASE_PHOTOS).map((p) => p.id),
      photoCount: chapterPhotos.length,
    });
  }
  return phases;
}

// ─── The process's stage, from the evidence ─────────────────────────────────

/** What the platform holds that opens a stage (PROCESS.md §2). */
export type StageFacts = {
  /** When the first of the project's files (plans, basic or execution project, measurements) was registered. */
  firstInputOn: string | null;
  /** When the first budget revision was drafted (by hand or by the AI). */
  firstDraftOn: string | null;
  /** When the client accepted the current contract. */
  acceptedOn: string | null;
  /** The days the hitos were paid, by code. */
  paidOn: ReadonlyMap<string, string>;
  /** The chapters of the contract (chapter 20 aside). */
  contractCodes: readonly string[];
  /** The actual dates recorded on Avance, by chapter code. */
  progress: ReadonlyMap<string, { actualStart: string | null; actualEnd: string | null }>;
};

/**
 * The day each stage's evidence appeared: 2 the project's files, 3 a budget
 * draft, 4 the accepted revision, 5 H0 paid, 6 a contract chapter started (the
 * works begun), 7 every contract chapter finished (on the last finish), 8 H9 paid.
 */
export function stageEvidence(facts: StageFacts): StageEvidence {
  const contract = facts.contractCodes.map((code) => facts.progress.get(code));
  const starts = contract.flatMap((p) => p?.actualStart ?? []).sort();
  const ends = contract.flatMap((p) => p?.actualEnd ?? []).sort();
  // The hito that closes a stage opens the next: H0 (stage 4) opens 5, H9 (7) opens 8.
  // Not H1: once the licence is paid the works still wait for their acta de inicio.
  const paidAfter = (stage: ObraStage) => facts.paidOn.get(STAGE_HITOS[stage]!) ?? null;
  const opened: Record<Exclude<ObraStage, 1>, string | null> = {
    2: facts.firstInputOn,
    3: facts.firstDraftOn,
    4: facts.acceptedOn,
    5: paidAfter(4),
    6: starts[0] ?? null,
    7: contract.length > 0 && ends.length === contract.length ? ends.at(-1)! : null,
    8: paidAfter(7),
  };
  return Object.fromEntries(Object.entries(opened).filter(([, on]) => on !== null)) as StageEvidence;
}

/** The furthest stage the evidence reaches; 1 without any. */
export const evidenceStage = (evidence: StageEvidence): ObraStage =>
  Math.max(1, ...Object.keys(evidence).map(Number)) as ObraStage;
