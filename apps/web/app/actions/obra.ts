"use server";

// Thin portal adapters over @repo/core's obra and hitos services
// (packages/core/src/obra.ts, hitos.ts), behind the project's Obra and
// Ventas tabs.

import {
  budgetService,
  canKeepPurchases,
  hitosService,
  obraService,
  type BudgetProgressInput,
  type HitoChangesInput,
  type HitoFileKind,
  type HitoPlanInput,
  type HitoSalesStateInput,
} from "@repo/core";
import { fieldsWithFile } from "../../lib/api";
import { mutate, mutateDashboard, read, type ObraState } from "./run";

// ─── Reads ───────────────────────────────────────────────────────────────────

export async function getProjectObra(projectId: string) {
  const result = await read((ctx) => obraService.getObra(ctx, projectId));
  return result && { obra: result.data, canManage: result.canManage };
}

export async function getProjectChapter(projectId: string, code: string) {
  const result = await read((ctx) => obraService.getChapter(ctx, projectId, code));
  return result && { ...result.data, canManage: result.canManage };
}

/** A hito, and whether the user issues its invoice and records its payments. */
export async function getProjectHito(projectId: string, hitoId: string) {
  const result = await read(async (ctx) => ({
    hito: await hitosService.getHito(ctx, projectId, hitoId),
    canBill: canKeepPurchases(ctx.role),
  }));
  return result && { ...result.data, canManage: result.canManage };
}

// ─── Obra ────────────────────────────────────────────────────────────────────

export async function setObraStageAction(projectId: string, stage: number): Promise<ObraState> {
  return mutate(projectId, (ctx) => obraService.setStage(ctx, projectId, { stage }));
}

export async function saveProgressAction(projectId: string, lines: BudgetProgressInput["lines"]): Promise<ObraState> {
  // Progress is recorded on the budget's lines.
  return mutate(projectId, (ctx) => budgetService.setProgress(ctx, projectId, { lines }));
}

// ─── Hitos ───────────────────────────────────────────────────────────────────

export async function updateHitoAction(projectId: string, hitoId: string, input: HitoChangesInput): Promise<ObraState> {
  return mutate(projectId, (ctx) => hitosService.updateHito(ctx, projectId, hitoId, input));
}

/** The Payments tab's plan editor: several hitos' % and chapters, all or nothing. */
export async function savePlanAction(projectId: string, hitos: HitoPlanInput["hitos"]): Promise<ObraState> {
  return mutate(projectId, (ctx) => hitosService.updatePlan(ctx, projectId, { hitos }));
}

/** Form action: { file, date }. */
export async function uploadHitoFileAction(
  projectId: string,
  hitoId: string,
  kind: HitoFileKind,
  _prevState: ObraState,
  formData: FormData,
): Promise<ObraState> {
  return mutate(projectId, (ctx) =>
    hitosService.uploadHitoFile(ctx, projectId, hitoId, kind, Object.fromEntries(formData)),
  );
}

export async function removeHitoFileAction(
  projectId: string,
  hitoId: string,
  kind: HitoFileKind,
): Promise<ObraState> {
  return mutate(projectId, (ctx) => hitosService.removeHitoFile(ctx, projectId, hitoId, kind));
}

// ─── Ventas: the hito's state and its payments ───────────────────────────────

/** The técnico's selector: «Pendiente» or «Hito alcanzado y facturar» (Ventas' list, and its badge, follow). */
export async function setHitoSalesStateAction(projectId: string, hitoId: string, input: HitoSalesStateInput): Promise<ObraState> {
  return mutateDashboard(projectId, (ctx) => hitosService.setSalesState(ctx, projectId, hitoId, input));
}

/** Form: the payment's fields as JSON in `data` (NewHitoPaymentInput), its proof in `file`. */
export async function addHitoPaymentAction(projectId: string, hitoId: string, formData: FormData): Promise<ObraState> {
  return mutateDashboard(projectId, (ctx) => hitosService.addPayment(ctx, projectId, hitoId, fieldsWithFile(formData)));
}

export async function cancelHitoPaymentAction(projectId: string, hitoId: string, paymentId: string): Promise<ObraState> {
  return mutateDashboard(projectId, (ctx) => hitosService.cancelHitoPayment(ctx, projectId, hitoId, paymentId));
}
