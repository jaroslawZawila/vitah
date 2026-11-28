import { z } from "zod";
import { isValidIban, normalizeIban } from "../contract";
import {
  comingDate,
  cents,
  id,
  oneOf,
  optionalText,
  requiredText,
  uploadedFile,
  workDate,
  type WithIdempotencyKey,
} from "./fields";

// The bodies of ../remittances' writes.

const iban = z
  .string({ error: "missing_fields" })
  .transform(normalizeIban)
  .refine(isValidIban, { error: "invalid_iban" });

/** A supplier's new bank account: it replaces the current one and waits for verification. */
export const bankAccountSchema = z.object({ iban, holder: requiredText(200) });

/** How the account was verified, by another channel than the one it came by (a call to the record's phone…). */
export const verifyAccountSchema = z.object({ note: requiredText(500) });

/** The responsable de Compras' review of an invoice: approve it, or mark an incident with why. */
export const invoiceApprovalSchema = z.object({
  decision: oneOf(["approve", "incident", "reopen"]),
  note: optionalText(500),
});

/** A remittance: the approved invoices to pay, the day to execute it, the account to charge. */
export const newRemittanceSchema = z.object({
  invoiceIds: z
    .array(id, { error: "missing_fields" })
    .min(1, { error: "missing_fields" })
    .max(200, { error: "invalid_input" }),
  // Never a day already past: the bank refuses the file.
  requestedOn: comingDate,
  debtorName: requiredText(140),
  debtorIban: iban,
});

/** What the bank did with one transfer: executed (with its day, amount and proof: it records the payment) or rejected. */
export const transferResultSchema = z.object({
  result: oneOf(["executed", "rejected"]),
  paidOn: workDate.optional(),
  amountCents: cents(1).optional(),
  note: optionalText(500),
  file: uploadedFile,
});

/** PUT /api/v1/purchases/suppliers/:id/bank-account. */
export type BankAccountInput = z.input<typeof bankAccountSchema>;
export type VerifyAccountInput = z.input<typeof verifyAccountSchema>;
export type InvoiceApprovalInput = z.input<typeof invoiceApprovalSchema>;
export type RemittanceInput = WithIdempotencyKey & z.input<typeof newRemittanceSchema>;
export type TransferResultInput = z.input<typeof transferResultSchema>;
