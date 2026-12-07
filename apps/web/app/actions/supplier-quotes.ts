"use server";

// Thin portal adapters over @repo/core's quote requests and received offers
// (packages/core/src/supplier-quotes.ts): Compras › Solicitudes de oferta, a
// request's page, the técnico's «Aprobar oferta» in the project's Compras and
// Administración's inbox in Pedidos.

import {
  canAdminister,
  canDecideTechnically,
  supplierQuotesService as svc,
  type SupplierQuoteCancelInput,
} from "@repo/core";
import { fieldsWithFiles } from "../../lib/api";
import { mutateDashboard, read, type ObraState } from "./run";

// ─── Reads ───────────────────────────────────────────────────────────────────

/** The tenant's requests (or one obra's), and whether the caller registers them (Administración, admins). */
export async function getQuotes(projectId?: string) {
  const result = await read(async (ctx) => ({
    list: await svc.listQuotes(ctx, { projectId }),
    canRegister: canAdminister(ctx.role),
  }));
  return result?.data ?? null;
}

/** One request, and what the caller may do on it. */
export async function getQuote(quoteId: string) {
  const result = await read(async (ctx) => ({
    quote: await svc.getQuote(ctx, quoteId),
    canRegister: canAdminister(ctx.role),
    canApprove: canDecideTechnically(ctx.role),
  }));
  return result?.data ?? null;
}

/** The suppliers a new request can go to. */
export async function getQuoteSuppliers() {
  const result = await read((ctx) => svc.listQuoteSuppliers(ctx));
  return result?.data ?? null;
}

/** The forms' choices for an obra: suppliers, budget lines, next offer number. */
export async function getQuoteForm(projectId: string) {
  const result = await read((ctx) => svc.getQuoteForm(ctx, projectId));
  return result?.data ?? null;
}

/** The obra's offers for the técnico's Compras, and whether the caller approves (admins, managers). */
export async function getProjectOffers(projectId: string) {
  const result = await read(async (ctx) => ({
    ...(await svc.listProjectOffers(ctx, projectId)),
    canApprove: canDecideTechnically(ctx.role),
  }));
  return result?.data ?? null;
}

/** Every obra's approved offers: Administración's inbox in Pedidos. */
export async function getApprovedOffers() {
  const result = await read((ctx) => svc.listApprovedOffers(ctx));
  return result?.data ?? null;
}

// ─── Writes ──────────────────────────────────────────────────────────────────

const write = (fn: Parameters<typeof mutateDashboard>[1]) => mutateDashboard(null, fn);

/** A write that adds files to a request's folder: the AI reviews them after the response. */
const upload = (fn: Parameters<typeof mutateDashboard>[1]) => mutateDashboard(null, fn, { review: true });

/** FormData: `data` (JSON: SupplierQuoteInput, with `idempotencyKey`) and `files`. → the new request's id too. */
export async function createQuoteAction(
  projectId: string,
  formData: FormData,
): Promise<(NonNullable<ObraState> & { quoteId?: string }) | null> {
  let made: { quoteId: string } | undefined;
  const state = await upload(async (ctx) => {
    const { fields, files } = fieldsWithFiles(formData);
    made = await svc.createQuote(ctx, projectId, fields, files);
  });
  return state?.success ? { ...state, ...made } : state;
}

/** FormData: `data` (JSON: SupplierOfferInput, with `idempotencyKey`) and `files`. → the offer's code too. */
export async function registerOfferAction(
  quoteId: string,
  formData: FormData,
): Promise<(NonNullable<ObraState> & { code?: string }) | null> {
  let made: { offerId: string; code: string } | undefined;
  const state = await upload(async (ctx) => {
    const { fields, files } = fieldsWithFiles(formData);
    made = await svc.registerOffer(ctx, quoteId, fields, files);
  });
  return state?.success ? { ...state, code: made?.code } : state;
}

/** FormData: `files` (and `data` with `offerId`, for an offer's). */
export async function addQuoteFilesAction(quoteId: string, formData: FormData): Promise<ObraState> {
  return upload(async (ctx) => {
    const { fields, files } = fieldsWithFiles(formData);
    await svc.addQuoteFiles(ctx, quoteId, files, typeof fields.offerId === "string" ? fields.offerId : undefined);
  });
}

export async function cancelQuoteAction(quoteId: string, input: SupplierQuoteCancelInput = {}): Promise<ObraState> {
  return write((ctx) => svc.cancelQuote(ctx, quoteId, input));
}

export async function cancelOfferAction(offerId: string, input: SupplierQuoteCancelInput = {}): Promise<ObraState> {
  return write((ctx) => svc.cancelOffer(ctx, offerId, input));
}

/** The técnico's approval: makes the order. → its id and number too. */
export async function approveOfferAction(
  offerId: string,
): Promise<(NonNullable<ObraState> & { orderId?: string; number?: number }) | null> {
  let made: { orderId: string; number: number } | undefined;
  const state = await write(async (ctx) => {
    made = await svc.approveOffer(ctx, offerId);
  });
  return state?.success ? { ...state, ...made } : state;
}
