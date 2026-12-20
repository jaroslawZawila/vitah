"use server";

// Thin portal adapters over @repo/core (packages/core/src/clients.ts): a customer's app account, managed on their
// page (Ventas › Clientes; the account is set up there, ./customers › createAppAccountAction).

import { CoreError, clientsService as svc, type ClientError, type Ctx } from "@repo/core";
import { revalidatePath } from "next/cache";
import { requireSession } from "../../lib/access";

export type ClientFormState = { error?: ClientError; success?: boolean } | null;

/** Runs a core mutation; returns `{ error: code }` for expected failures. */
async function mutate(fn: (ctx: Ctx) => Promise<unknown>): Promise<ClientFormState> {
  const ctx = await requireSession();
  try {
    await fn(ctx);
  } catch (err) {
    if (err instanceof CoreError) return { error: err.code as ClientError };
    throw err;
  }
  // The app account is managed on its customer's page (Ventas › Clientes).
  revalidatePath("/dashboard/ventas/clientes", "layout");
  return { success: true };
}

export async function setClientPasswordAction(
  clientId: string,
  _prevState: ClientFormState,
  formData: FormData,
): Promise<ClientFormState> {
  return mutate((ctx) => svc.setClientPassword(ctx, clientId, Object.fromEntries(formData)));
}

/** The client's request for their account to be deleted is handled: its pill goes. */
export async function clearDeletionRequestAction(clientId: string): Promise<ClientFormState> {
  return mutate((ctx) => svc.clearDeletionRequest(ctx, clientId));
}

/** Closes the client's account (`active: false`) or opens it again. */
export async function setClientActiveAction(clientId: string, active: boolean): Promise<ClientFormState> {
  return mutate((ctx) => svc.setClientActive(ctx, clientId, { active }));
}
