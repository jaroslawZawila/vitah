import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, eq, users } from "@repo/db";
import { createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { signInAs } from "../../test/session";
import { TO_LOGIN } from "../../test/navigation";
import { clientAccountService, clientsService } from "@repo/core";
import { clearDeletionRequestAction, setClientActiveAction, setClientPasswordAction } from "./clients";

// The service itself is covered in packages/core; these tests cover the adapter (a customer's app account, on their
// page in Ventas › Clientes): session → core → `{ error }` / revalidation.

vi.mock("@repo/auth/context", async () => (await import("../../test/session")).sessionMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { revalidatePath } = await import("next/cache");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function setup() {
  const tenant = await createTestTenant();
  const admin = await createTestUser(tenant.id, { role: "admin" });
  const ctx = { tenantId: tenant.id, userId: admin.id, role: "admin" as const };
  const { id: clientId } = await clientsService.createClient(ctx, {
    firstName: "Ana",
    surnames: "García",
    email: "ana@example.com",
    password: "Client-pass1",
  });
  signInAs(ctx);
  return { tenant, admin, clientId };
}

const account = async (id: string) => (await db.query.users.findFirst({ where: eq(users.id, id) }))!;

beforeEach(async () => {
  await resetDatabase();
  vi.mocked(revalidatePath).mockClear();
});

describe("client app account actions", () => {
  it("sets a client's password and refreshes the customers' pages", async () => {
    const { clientId } = await setup();
    expect(await setClientPasswordAction(clientId, null, form({ password: "Brand-new-pass1" }))).toEqual({ success: true });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/ventas/clientes", "layout");
  });

  it("returns core errors as form state without revalidating", async () => {
    const { clientId } = await setup();
    expect(await setClientPasswordAction(clientId, null, form({ password: "short" }))).toEqual({ error: "weak_password" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("marks a client's deletion request as handled", async () => {
    const { tenant, clientId } = await setup();
    await clientAccountService.requestDeletion(tenant.id, clientId);
    expect((await account(clientId)).deletionRequestedAt).not.toBeNull();

    expect(await clearDeletionRequestAction(clientId)).toEqual({ success: true });
    expect((await account(clientId)).deletionRequestedAt).toBeNull();
    expect(await clearDeletionRequestAction("no-such-client")).toEqual({ error: "not_found" });
  });

  it("closes a client's account and opens it again", async () => {
    const { clientId } = await setup();
    expect(await setClientActiveAction(clientId, false)).toEqual({ success: true });
    expect((await account(clientId)).active).toBe(false);
    expect(await setClientActiveAction(clientId, true)).toEqual({ success: true });
    expect((await account(clientId)).active).toBe(true);
    expect(await setClientActiveAction("no-such-client", false)).toEqual({ error: "not_found" });
  });

  it("returns forbidden for non-admins", async () => {
    const { tenant, admin, clientId } = await setup();
    signInAs({ tenantId: tenant.id, userId: admin.id, role: "manager" });
    expect(await setClientPasswordAction(clientId, null, form({ password: "Brand-new-pass1" }))).toEqual({ error: "forbidden" });
    expect(await clearDeletionRequestAction(clientId)).toEqual({ error: "forbidden" });
    expect(await setClientActiveAction(clientId, false)).toEqual({ error: "forbidden" });
  });

  it("rejects anonymous requests", async () => {
    signInAs(null);
    await expect(clearDeletionRequestAction("x")).rejects.toEqual(TO_LOGIN);
    await expect(setClientActiveAction("x", false)).rejects.toEqual(TO_LOGIN);
  });
});
