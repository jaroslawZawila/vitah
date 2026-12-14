import { z } from "zod";
import { PURCHASE_KINDS, SUBJECT_CODE_PATTERN } from "../contract";
import { calendarDate, id, oneOf, optionalText, orNull, requiredText, uploadedFile, type WithIdempotencyKey } from "./fields";
import { MAX_NOTE, MAX_NOTES, orderLinesSchema } from "./purchasing";

// The bodies of ../supplier-quotes' writes. The supplier (the tenant's, able to take the kind) and the lines
// (the obra's budget, once each) are checked there, after parse; so are the files (type by their bytes, size),
// that a request's chapter is one it can be for and that it has its subject's code, from that chapter or typed.

const MAX_SUBJECT = 200;

/** EST, written in any case: stored in capitals. */
const subjectCode = z
  .string({ error: "missing_fields" })
  .transform((code) => code.trim().toUpperCase())
  .refine((code) => SUBJECT_CODE_PATTERN.test(code), {
    error: "invalid_input",
  });

/**
 * A new request for an offer: one supplier, the budget chapter it is for ("03", or an option's "OP1"), a subject,
 * the day it was asked; no answer date. `kind` and `subjectCode` are what older clients still send: without them
 * (missing, null or "") the kind is the supplier's and the code the chapter's.
 */
export const newQuoteSchema = z.object({
  subcontractorId: id,
  kind: orNull(oneOf(PURCHASE_KINDS)),
  chapterCode: orNull(z.string({ error: "invalid_input" })),
  subjectCode: orNull(subjectCode),
  subject: requiredText(MAX_SUBJECT),
  requestedOn: calendarDate,
  notes: optionalText(MAX_NOTES),
  /** Saving without a PDF or without an e-mail needs this, from the "save anyway" button. */
  saveIncomplete: z.boolean({ error: "invalid_input" }).default(false),
});

/** An offer received for a request: the day, the lines it covers (each its part, without VAT). */
export const newOfferSchema = z.object({
  receivedOn: calendarDate,
  lines: orderLinesSchema,
  notes: optionalText(MAX_NOTES),
});

/** Why a request or an offer is cancelled, optionally. */
export const cancelQuoteSchema = z.object({ note: optionalText(MAX_NOTE) });

// ─── What callers send (re-exported by ../contract, types only) ──────────────

/** POST /api/v1/projects/:id/purchases/quotes (multipart: `data` + `files`), createQuoteAction. */
export type SupplierQuoteInput = WithIdempotencyKey & z.input<typeof newQuoteSchema>;
/** POST /api/v1/purchases/quotes/:quoteId/offers (multipart: `data` + `files`), registerOfferAction. */
export type SupplierOfferInput = WithIdempotencyKey & z.input<typeof newOfferSchema>;
/** POST …/quotes/:quoteId/cancel, …/offers/:offerId/cancel. */
export type SupplierQuoteCancelInput = z.input<typeof cancelQuoteSchema>;
