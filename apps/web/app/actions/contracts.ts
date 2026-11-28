"use server";

// Thin portal adapters over @repo/core's contracts (packages/core/src/contracts.ts): Ventas › Contratos.

import { canAdminister, contractsService as svc, type ContractSignedInput } from "@repo/core";
import { mutateDashboard, read, type ObraState } from "./run";

export async function getContracts() {
  const result = await read(async (ctx) => ({
    list: await svc.listContracts(ctx),
    canWrite: canAdminister(ctx.role),
  }));
  return result?.data ?? null;
}

export async function getContract(contractId: string) {
  const result = await read(async (ctx) => ({
    contract: await svc.getContract(ctx, contractId),
    canWrite: canAdminister(ctx.role),
  }));
  return result?.data ?? null;
}

const write = (fn: Parameters<typeof mutateDashboard>[1]) => mutateDashboard(null, fn);

/** «Generar contrato» → its id too. */
export async function generateContractAction(
  projectId: string,
): Promise<(NonNullable<ObraState> & { contractId?: string }) | null> {
  let made: { contractId: string } | undefined;
  const state = await write(async (ctx) => {
    made = await svc.generateContract(ctx, projectId);
  });
  return state?.success ? { ...state, ...made } : state;
}

/** FormData: { kind, file, note? }. */
export async function addContractFileAction(contractId: string, formData: FormData): Promise<ObraState> {
  return write((ctx) => svc.addContractFile(ctx, contractId, Object.fromEntries(formData)));
}

export async function confirmSignedAction(contractId: string, input: ContractSignedInput): Promise<ObraState> {
  return write((ctx) => svc.confirmSigned(ctx, contractId, input));
}
