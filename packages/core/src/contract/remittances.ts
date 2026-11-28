// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

import type { PurchaseInvoiceApproval } from "./purchase-invoices";

// ─── Supplier bank accounts and SEPA remittances (Compras › Facturas y pagos) ─
// Administración enters a supplier's IBAN; it goes into a remittance only once a person has verified it by another
// channel. A remittance is a file of transfers (SEPA pain.001) of approved invoices, of any obra: preparing it pays
// nothing. Each transfer is confirmed afterwards, once the bank executed it (that records the payment), or marked
// rejected. Web-only, staff-only.

export const REMITTANCE_LINE_STATUSES = ["pending", "executed", "rejected"] as const;
export type RemittanceLineStatus = (typeof REMITTANCE_LINE_STATUSES)[number];
export type { PurchaseInvoiceApproval };

/** "REM-2026-014": the year it was prepared and its number in the company. */
export const remittanceLabel = (number: number, createdAt: string) =>
  `REM-${createdAt.slice(0, 4)}-${String(number).padStart(3, "0")}`;

/** An IBAN as stored: upper case, no spaces. */
export const normalizeIban = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();

/** Whether an IBAN's check digits are right (ISO 13616, mod 97). */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const char of moved) {
    const digits = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

/** "ES•• •••• •••• •••• •••• 4410": the last four only. */
export const maskIban = (iban: string) => `${iban.slice(0, 2)}•• •••• ${iban.slice(-4)}`;

export type SupplierBankAccount = {
  id: string;
  /** Whole for who manages payments; masked for the others. */
  iban: string;
  holder: string;
  createdBy: string | null;
  createdAt: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  verificationNote: string | null;
  supersededAt: string | null;
};

/** GET /api/v1/purchases/suppliers/:id/bank-accounts: the current account first, then the ones it replaced. */
export type SupplierBankAccounts = { accounts: SupplierBankAccount[] };

/** An invoice as the remittance form offers it: what is owed and whether it can go in, and why not. */
export type RemittableInvoice = {
  invoiceId: string;
  number: string;
  supplierName: string;
  subcontractorId: string;
  projectRef: string;
  dueOn: string | null;
  /** What is owed now (with VAT, retention aside). */
  owedCents: number;
  approvalStatus: PurchaseInvoiceApproval;
  /** Why it can't go in a remittance; null when it can. */
  blocked: "not_approved" | "no_account" | "account_unverified" | "in_remittance" | null;
  account: { id: string; iban: string; holder: string } | null;
};

/** GET /api/v1/purchases/remittances/form */
export type RemittanceForm = { invoices: RemittableInvoice[]; today: string };

export type RemittanceLine = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  creditorName: string;
  iban: string;
  amountCents: number;
  concept: string;
  status: RemittanceLineStatus;
  paymentId: string | null;
  resultNote: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
};

export type RemittanceListItem = {
  id: string;
  number: number;
  label: string;
  requestedOn: string;
  createdAt: string;
  createdBy: string | null;
  amountCents: number;
  lines: number;
  pending: number;
};

/** GET /api/v1/purchases/remittances */
export type RemittanceList = { remittances: RemittanceListItem[] };

/** GET /api/v1/purchases/remittances/:remittanceId */
export type RemittanceDetail = RemittanceListItem & {
  debtorName: string;
  debtorIban: string;
  transfers: RemittanceLine[];
};
