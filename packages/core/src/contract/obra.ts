// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

import type { BudgetChapter } from "./budget";
import type { MilestoneState } from "./construction";

// ─── Obra: budget, progress and payment hitos ────────────────────────────────
// features/construction_process/PROCESS.md. Money is in euro cents; `…Pct` are
// whole percents; `…Bp` are basis points (13 % = 1300). Dates are YYYY-MM-DD.

/** Stages of the construction process, 1–8 (PROCESS.md §2). */
export const OBRA_STAGES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type ObraStage = (typeof OBRA_STAGES)[number];
/** Stage 6: the works themselves, from the acta de inicio. */
export const EXECUTION_STAGE: ObraStage = 6;
/** Stage 8: H9 paid, the home handed over. */
export const HANDED_OVER_STAGE: ObraStage = 8;

export type BudgetRevisionStatus = "draft" | "issued" | "accepted" | "rejected" | "superseded";
/** A chapter's, phase's or line's progress. */
export type ProgressStatus = "pending" | "active" | "done";
/**
 * A payment hito's statuses, in order: work under way → reached (its chapters at
 * 100 %, or marked by the técnico) → invoiced → paid.
 */
export const HITO_STATUSES = ["pending", "active", "ready", "invoiced", "paid"] as const;
export type HitoStatus = (typeof HITO_STATUSES)[number];

/**
 * A hito's place in Ventas (the spec's four states): «Pendiente» → «Hito alcanzado y facturar» (the técnico marked
 * it, or its contract was signed: on Ventas' list to invoice) → «Factura emitida» (its invoice registered; partly
 * collected stays here) → «Cobrado» (collected in full).
 */
export const HITO_SALES_STATES = ["pending", "requested", "invoiced", "paid"] as const;
export type HitoSalesState = (typeof HITO_SALES_STATES)[number];
/** What the técnico's selector sets: the other two follow the invoice and the payments. */
export type HitoSalesChoice = Extract<HitoSalesState, "pending" | "requested">;

/** A hito the client owes: its invoice is issued, not yet paid. */
export const isAwaitingPayment = (status: HitoStatus) => status === "invoiced";

/** The stages of the process that a standard hito closes (PROCESS.md §2). */
export const STAGE_HITOS: Partial<Record<ObraStage, string>> = { 4: "H0", 5: "H1", 7: "H9" };
/**
 * The day the platform first held the evidence that opens each stage from 2
 * on (YYYY-MM-DD): the project's files registered, a budget draft, a revision
 * accepted, H0 paid, a chapter started, every chapter finished, H9 paid. The
 * stage rises to the last of them on its own (never down); staff may still
 * set it by hand.
 */
export type StageEvidence = Partial<Record<ObraStage, string>>;
export type HitoFileKind = "acta" | "invoice";

/** Longest budget chapter or line code ("05", "05.01"); also tags photos. */
export const MAX_CHAPTER_CODE = 20;

export type Hito = {
  id: string;
  code: string;
  name: string;
  pctBp: number;
  /** % × the budget's total, without VAT. */
  amountCents: number;
  vatCents: number;
  /** What the client pays: amount + VAT. */
  totalCents: number;
  scope: string;
  billingMoment: string;
  /** Invoiced when the contract is signed (H0): confirming its signatures (API only) puts it on the list. */
  invoiceOnSigning: boolean;
  status: HitoStatus;
  /** Its place in Ventas. */
  salesState: HitoSalesState;
  /**
   * Its state as every page of the portal names it (Obra › Hitos, Ventas, its own page): `salesState` told apart
   * where its chapters are all finished and nobody has marked it to invoice yet (`reached`).
   */
  milestoneState: MilestoneState;
  /** How far its chapters are, weighted by their amounts. */
  readyPct: number;
  chapters: { code: string; name: string; totalCents: number; progressPct: number }[];
  /** The old conditions for the acta. Deprecated: nothing reads them. */
  checks: { id: string; label: string; done: boolean }[];
  /** Photos of the acta fotográfica (none new since 2026-12-29). */
  photoIds: string[];
  /** Set while the signed acta (PDF) is uploaded (none new since 2026-12-29). */
  actaSignedOn: string | null;
  /** Set while the invoice (PDF) is uploaded. */
  invoicedOn: string | null;
  /** The invoice's number, as Administración issued it (Ventas). */
  invoiceNumber: string | null;
  /** 5 business days after the invoice. */
  dueOn: string | null;
  /** The day it was collected in full (the payment that completed `totalCents`); null until then. */
  paidOn: string | null;
  /** What its payments add up to once collected in full; null until then. */
  paidAmountCents: number | null;
  /** What its payments add up to so far, with VAT (partial ones too). */
  collectedCents: number;
  /** What is still to collect of `totalCents`; never below 0. */
  balanceCents: number;
  /** Since when it waits on Ventas' list to invoice («Hito alcanzado y facturar»); null when it doesn't. */
  invoiceRequestedAt: string | null;
};

/** One collection of a hito (Ventas): its day, amount with VAT and proof. Cancelled ones are history only. */
export type HitoPayment = {
  id: string;
  paidOn: string;
  amountCents: number;
  note: string | null;
  /** The proof's file name and size; null without one. */
  proof: { filename: string; sizeBytes: number } | null;
  createdBy: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelledBy: string | null;
};

/** What the history keeps of an acta or invoice PDF (never where it is stored). */
export type HitoFileFacts = { date: string | null; sizeBytes: number | null };
/** What the history keeps of a payment (`paymentId` on those registered since payments add up). */
export type HitoPaymentFacts = { paidOn: string; amountCents: number | null; paymentId?: string };
/** What the history keeps of a request to invoice. */
export type HitoRequestFacts = { source: InvoiceRequestSource };

/**
 * One entry of a hito's history: its acta or invoice uploaded (`previous`: the
 * one it replaced) or removed, its payment registered (`previous`: the one it
 * corrected) or cancelled. Staff-only, web-only: the client never sees it.
 */
export type HitoEvent = {
  id: string;
  /** When it was recorded (ISO). */
  at: string;
  /** Who did it; null once that user is deleted. */
  userName: string | null;
} & (
  | {
      action: "acta_uploaded" | "invoice_uploaded";
      detail: HitoFileFacts & { previous: HitoFileFacts | null };
      /** Its PDF is the hito's file now (the others are history, all still downloadable). */
      current: boolean;
    }
  | { action: "acta_removed" | "invoice_removed"; detail: HitoFileFacts }
  | { action: "payment_registered"; detail: HitoPaymentFacts & { previous: HitoPaymentFacts | null } }
  | { action: "payment_cancelled"; detail: HitoPaymentFacts }
  | { action: "invoice_requested" | "invoice_request_withdrawn"; detail: HitoRequestFacts }
);
export type HitoEventAction = HitoEvent["action"];

/** GET /api/v1/projects/:id/hitos/:hitoId: the hito with its payments (oldest first) and history (newest first). */
export type HitoDetail = Hito & { payments: HitoPayment[]; events: HitoEvent[] };

/** Why a hito went on Ventas' list to invoice: its last chapter finished (before 2026-12-20), the técnico, the contract signed. */
export const INVOICE_REQUEST_SOURCES = ["chapters", "manual", "signing"] as const;
export type InvoiceRequestSource = (typeof INVOICE_REQUEST_SOURCES)[number];

/** The works' calendar: from the project's start date to its completion date. */
export type ObraTerm = {
  startDate: string;
  completionDate: string;
  /** Week of the works today (1…); 0 before they start. */
  week: number;
  totalWeeks: number;
  /** Days past the completion date. */
  lateDays: number;
};

/** GET /api/v1/projects/:id/obra: the Obra page. */
export type ProjectObra = {
  stage: ObraStage;
  /** What has moved the stage on its own, by the stage it opened. */
  stageEvidence: StageEvidence;
  /** The accepted revision, or null before one is accepted. */
  budget: {
    revisionId: string;
    number: number;
    reference: string | null;
    totalCents: number;
    vatRateBp: number;
    acceptedAt: string | null;
  } | null;
  executedCents: number;
  progressPct: number;
  paidCents: number;
  invoicedUnpaidCents: number;
  /** The rest of the price: neither paid nor invoiced. */
  toInvoiceCents: number;
  /** What the hitos' % add up to; 10 000 when the plan is complete. */
  planPctBp: number;
  term: ObraTerm | null;
  chapters: Omit<
    BudgetChapter,
    "lines" | "id" | "previousTotalCents" | "change" | "changeNote" | "pdfNote" | "computed" | "lineCount" | "perM2Cents" | "priceCents"
  >[];
  hitos: Hito[];
};

/** A phase of the app's Obra tab: the pre-construction steps, then one per hito. */
export type MobilePhase = {
  /** "pre", or the hito's code. */
  key: string;
  /** The hito's name; null for "pre" (the app names it). */
  name: string | null;
  status: ProgressStatus;
  progressPct: number;
  finishedOn: string | null;
  /** When its chapters are planned to be done (the approved Planning baseline); null without one, or for "pre". */
  plannedEnd: string | null;
  /** The hitos it stands for: its own, or for "pre" the ones before the works. */
  hitoIds: string[];
  chapters: { code: string; name: string; totalCents: number; progressPct: number }[];
  checks: { id: string; label: string; done: boolean }[];
  /** Newest photos of its chapters (up to 3), and how many there are. */
  photoIds: string[];
  photoCount: number;
};

/** GET /api/mobile/obra. */
export type MobileObra = {
  stage: ObraStage;
  progressPct: number;
  totalCents: number;
  vatRateBp: number;
  paidCents: number;
  /** Between the dates the client is told: the approved plan's start and end, else the project's dates. */
  term: ObraTerm | null;
  phases: MobilePhase[];
  /** The phase under way: the first one not done; null once all are. */
  currentPhaseKey: string | null;
  hitos: Hito[];
};

/** Error codes of the obra services (`{ error: code }` in the API). */
export type ObraError =
  | "fixed_chapters"
  | "not_issued"
  | "change_reason_required"
  | "generation_running"
  | "ai_limit_reached"
  | "too_many_pages"
  | "no_documents"
  /** More than one existing budget to copy in one AI run. */
  | "several_budgets"
  | "missing_fields"
  | "invalid_input"
  | "invalid_stage"
  | "invalid_date"
  | "invalid_state"
  | "duplicate_code"
  | "unknown_chapter"
  | "unknown_line"
  | "unknown_supplier"
  | "supplies_only"
  | "has_invoices"
  | "has_payments"
  /** The hito's invoice is registered: it can't go back to «Pendiente». */
  | "already_invoiced"
  | "duplicate_number"
  | "milestones_mismatch"
  | "milestones_cut"
  | "exceeds_amount"
  | "request_not_approved"
  | "line_taken"
  | "offer_not_received"
  | "offer_unavailable"
  | "request_unavailable"
  | "missing_documents"
  | "invalid_iban"
  | "not_approved"
  | "no_account"
  | "account_unverified"
  | "in_remittance"
  | "unreadable"
  | "no_changes"
  | "below_invoiced"
  | "budget_exists"
  | "draft_exists"
  | "no_budget"
  | "not_draft"
  | "not_accepted"
  | "missing_file"
  | "invalid_file_type"
  | "file_too_large"
  | "project_not_found"
  | "idempotency_key_reused"
  | "exclusion_exists"
  | "exclusion_library_full"
  | "too_many_exclusions"
  | "not_found"
  | "forbidden";
