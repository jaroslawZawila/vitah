import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, eq, projects } from "@repo/db";
import {
  createTestProject,
  createTestTenant,
  createTestUser,
  resetDatabase,
} from "@repo/db/testing";
import { files } from "@repo/core/testing";
import { signInAs } from "../../test/session";
import { TO_LOGIN } from "../../test/navigation";
import {
  addCustomerFileAction,
  createAppAccountAction,
  createCustomerAction,
  getCustomer,
  getCustomerOptions,
  getCustomers,
  setProjectCustomerAction,
  updateCustomerAction,
} from "./customers";

// The service is covered in packages/core; these tests cover the adapter: session → core → `{ error }` / revalidation.

vi.mock("@repo/core/storage", () => import("@repo/core/testing"));
vi.mock(
  "@repo/auth/context",
  async () => (await import("../../test/session")).sessionMock,
);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { revalidatePath } = await import("next/cache");

async function setup(
  role: "admin" | "administration" | "viewer" = "administration",
) {
  const tenant = await createTestTenant();
  const user = await createTestUser(tenant.id, { role });
  signInAs({ tenantId: tenant.id, userId: user.id, role });
  return { tenant, user };
}

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.mocked(revalidatePath).mockClear();
});

describe("customer actions", () => {
  it("creates, lists, searches and changes a customer", async () => {
    await setup();
    const created = await createCustomerAction({
      firstName: "Ana",
      surnames: "García",
      taxId: "",
    });
    expect(created).toMatchObject({ success: true, id: expect.any(String) });
    expect(revalidatePath).toHaveBeenCalledWith(
      "/dashboard/ventas/clientes",
      "layout",
    );
    expect(
      await updateCustomerAction(created!.id!, { city: "Santander" }),
    ).toEqual({ success: true });
    expect((await getCustomers("garc"))!.customers).toMatchObject([
      { code: "CLI001", city: "Santander" },
    ]);
    expect(await getCustomerOptions()).toMatchObject([
      { code: "CLI001", name: "Ana García", hasApp: false },
    ]);
    expect(await createCustomerAction({ firstName: "" })).toEqual({
      error: "missing_fields",
    });
  });

  it("attaches a PDF, sets up the app account and names a project's customer", async () => {
    const { tenant, user } = await setup("admin");
    const { id } = (await createCustomerAction({ firstName: "Ana" }))!;
    const form = new FormData();
    form.set(
      "file",
      new File(["%PDF-1.7"], "dni.pdf", { type: "application/pdf" }),
    );
    expect(await addCustomerFileAction(id!, form)).toEqual({ success: true });
    expect(
      await createAppAccountAction(id!, {
        email: "ana@example.com",
        password: "S3cret-pass",
      }),
    ).toEqual({ success: true });
    const project = await createTestProject(tenant.id);
    expect(await setProjectCustomerAction(project.id, id!)).toEqual({
      success: true,
    });
    expect(revalidatePath).toHaveBeenCalledWith(
      `/dashboard/projects/${project.id}`,
      "layout",
    );
    const customer = await getCustomer(id!);
    expect(customer).toMatchObject({
      app: "active",
      files: [{ filename: "dni.pdf" }],
      projects: [{ id: project.id }],
    });
    const [row] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, project.id));
    expect(row!.clientUserId).toBe(customer!.appAccount!.userId);
    expect(user).toBeTruthy();
  });

  it("returns a viewer's writes as forbidden while they read", async () => {
    const { tenant } = await setup("viewer");
    expect(await createCustomerAction({ firstName: "Ana" })).toEqual({
      error: "forbidden",
    });
    const project = await createTestProject(tenant.id);
    expect(await setProjectCustomerAction(project.id, null)).toEqual({
      error: "forbidden",
    });
    expect((await getCustomers())!.customers).toEqual([]);
  });

  it("rejects anonymous requests", async () => {
    signInAs(null);
    await expect(createCustomerAction({ firstName: "Ana" })).rejects.toEqual(
      TO_LOGIN,
    );
    await expect(getCustomers()).rejects.toEqual(TO_LOGIN);
  });
});
