"use server";

// Thin portal adapters over @repo/core's bank accounts, invoice review and SEPA remittances
// (packages/core/src/remittances.ts): Compras › Facturas y pagos, Remesas and a supplier's page.

import {
  canAdminister,
  remittancesService as svc,
  type BankAccountInput,
  type InvoiceApprovalInput,
  type RemittanceInput,
  type VerifyAccountInput,
} from "@repo/core";
import { fieldsWithFile } from "../../lib/api";
import { mutateDashboard, read, type ObraState } from "./run";

export async function getBankAccounts(subcontractorId: string) {
  const result = await read(async (ctx) => ({
    ...(await svc.listBankAccounts(ctx, subcontractorId)),
    canWrite: canAdminister(ctx.role),
  }));
  return result?.data ?? null;
}

export async function getRemittanceForm() {
  const result = await read((ctx) => svc.getRemittanceForm(ctx));
  return result?.data ?? null;
}

export async function getRemittances() {
  const result = await read(async (ctx) => ({
    ...(await svc.listRemittances(ctx)),
    canWrite: canAdminister(ctx.role),
  }));
  return result?.data ?? null;
}

export async function getRemittance(remittanceId: string) {
  const result = await read(async (ctx) => ({
    remittance: await svc.getRemittance(ctx, remittanceId),
    canWrite: canAdminister(ctx.role),
  }));
  return result?.data ?? null;
}

const write = (fn: Parameters<typeof mutateDashboard>[1]) => mutateDashboard(null, fn);

export async function setBankAccountAction(subcontractorId: string, input: BankAccountInput): Promise<ObraState> {
  return write((ctx) => svc.setBankAccount(ctx, subcontractorId, input));
}

export async function verifyBankAccountAction(accountId: string, input: VerifyAccountInput): Promise<ObraState> {
  return write((ctx) => svc.verifyBankAccount(ctx, accountId, input));
}

export async function reviewInvoiceAction(invoiceId: string, input: InvoiceApprovalInput): Promise<ObraState> {
  return write((ctx) => svc.reviewInvoice(ctx, invoiceId, input));
}

export async function createRemittanceAction(
  input: RemittanceInput,
): Promise<(NonNullable<ObraState> & { remittanceId?: string }) | null> {
  let made: { remittanceId: string } | undefined;
  const state = await write(async (ctx) => {
    made = await svc.createRemittance(ctx, input);
  });
  return state?.success ? { ...state, ...made } : state;
}

/** FormData: `data` (JSON: { result, paidOn?, amountCents?, note? }) and the bank's proof in `file`, as the API takes it. */
export async function resolveTransferAction(lineId: string, formData: FormData): Promise<ObraState> {
  // The proof is a payment's: the AI reviews it like any other.
  return mutateDashboard(null, (ctx) => svc.resolveTransfer(ctx, lineId, fieldsWithFile(formData)), { review: true });
}
