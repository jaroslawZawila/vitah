import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTestProject,
  createTestTenant,
  createTestUser,
  resetDatabase,
} from "@repo/db/testing";
import { hitosService, type Ctx } from "@repo/core";
import { files } from "@repo/core/testing";
import { seedObra } from "@repo/core/seed";
import { signInAs } from "../../test/session";
import {
  getInvoiceableHitos,
  getSalesCounts,
  markWithdrawalSeenAction,
} from "./sales";

// The service is covered in packages/core; these tests cover the adapter: session → core → `{ error }` / revalidation.

vi.mock("@repo/core/storage", () => import("@repo/core/testing"));
vi.mock(
  "@repo/auth/context",
  async () => (await import("../../test/session")).sessionMock,
);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { revalidatePath } = await import("next/cache");

async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: Ctx["role"]): Promise<Ctx> => ({
    tenantId: tenant.id,
    userId: (await createTestUser(tenant.id, { role: r })).id,
    role: r,
  });
  const admin = await role("admin");
  const project = await createTestProject(tenant.id);
  await seedObra(admin, project.id);
  const h4 = (await hitosService.listHitos(admin, project.id)).find(
    (h) => h.code === "H4",
  )!;
  return {
    admin,
    office: await role("administration"),
    viewer: await role("viewer"),
    project,
    h4,
  };
}

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.mocked(revalidatePath).mockClear();
});

describe("sales actions", () => {
  it("list the hitos to invoice and the corrections, count them, and mark a correction seen", async () => {
    const s = await setup();
    await hitosService.setSalesState(s.admin, s.project.id, s.h4.id, {
      state: "requested",
    });
    signInAs(s.viewer);
    expect(await getInvoiceableHitos()).toMatchObject({
      hitos: [{ hitoId: s.h4.id }],
      withdrawn: [],
      role: "viewer",
    });
    expect(await getSalesCounts()).toEqual({ toInvoice: 1, withdrawn: 0 });

    await hitosService.setSalesState(s.admin, s.project.id, s.h4.id, {
      state: "pending",
    });
    const { withdrawn } = (await getInvoiceableHitos())!;
    expect(await markWithdrawalSeenAction(withdrawn[0]!.requestId)).toEqual({
      error: "forbidden",
    });
    signInAs(s.office);
    expect(await markWithdrawalSeenAction(withdrawn[0]!.requestId)).toEqual({
      success: true,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard", "layout");
    expect(await getSalesCounts()).toEqual({ toInvoice: 0, withdrawn: 0 });
    expect(await markWithdrawalSeenAction("no-such-request")).toEqual({
      error: "not_found",
    });
  });
});
