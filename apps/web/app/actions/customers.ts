"use server";

// Thin portal adapters over @repo/core's customers (packages/core/src/customers.ts): Ventas › Clientes, and a
// project's customer.

import {
  customersService as svc,
  type CustomerAppAccountInput,
  type CustomerChangesInput,
  type CustomerInput,
} from "@repo/core";
import { revalidatePath } from "next/cache";
import { mutate, read, type ActionState } from "./run";
import type { CustomerError } from "@repo/core/contract";

export type CustomerState =
  | (NonNullable<ActionState<CustomerError>> & { id?: string })
  | null;

/** Ventas › Clientes, searched on the server. */
export async function getCustomers(q?: string) {
  const result = await read((ctx) => svc.listCustomers(ctx, { q }));
  return result && { customers: result.data, role: result.role };
}

export async function getCustomer(id: string) {
  return (await read((ctx) => svc.getCustomer(ctx, id)))?.data ?? null;
}

/** The customers to pick a project's from. */
export async function getCustomerOptions() {
  return (await read((ctx) => svc.listCustomerOptions(ctx)))?.data ?? [];
}

const refresh = () => revalidatePath("/dashboard/ventas/clientes", "layout");

export async function createCustomerAction(
  input: CustomerInput,
): Promise<CustomerState> {
  let id: string | undefined;
  const state = await mutate<CustomerError>(null, async (ctx) => {
    ({ id } = await svc.createCustomer(ctx, input));
  });
  if (state?.success) refresh();
  return state && { ...state, id };
}

export async function updateCustomerAction(
  id: string,
  input: CustomerChangesInput,
): Promise<CustomerState> {
  const state = await mutate<CustomerError>(null, (ctx) =>
    svc.updateCustomer(ctx, id, input),
  );
  // Its projects' pages name it too.
  if (state?.success) revalidatePath("/dashboard", "layout");
  return state;
}

/** Form: { file } — a PDF with the customer's details. */
export async function addCustomerFileAction(
  id: string,
  formData: FormData,
): Promise<CustomerState> {
  const state = await mutate<CustomerError>(null, (ctx) =>
    svc.addCustomerFile(ctx, id, Object.fromEntries(formData)),
  );
  if (state?.success) refresh();
  return state;
}

export async function createAppAccountAction(
  id: string,
  input: CustomerAppAccountInput,
): Promise<CustomerState> {
  const state = await mutate<CustomerError>(null, (ctx) =>
    svc.createAppAccount(ctx, id, input),
  );
  if (state?.success) revalidatePath("/dashboard", "layout");
  return state;
}

/** The project's customer (null for none). */
export async function setProjectCustomerAction(
  projectId: string,
  customerId: string | null,
): Promise<CustomerState> {
  const state = await mutate<CustomerError>(projectId, (ctx) =>
    svc.setProjectCustomer(ctx, projectId, { customerId }),
  );
  if (state?.success) refresh();
  return state;
}
