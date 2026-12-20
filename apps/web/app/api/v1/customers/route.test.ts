import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTestProject,
  createTestTenant,
  resetDatabase,
} from "@repo/db/testing";
import { files } from "@repo/core/testing";
import { apiRequest, routeParams, staffToken } from "../../../../test/api";
import { GET as list, POST as create } from "./route";
import { GET as getOne, PATCH as update } from "./[id]/route";
import { POST as addFile } from "./[id]/files/route";
import { GET as getFile } from "./[id]/files/[fileId]/route";
import { POST as appAccount } from "./[id]/app-account/route";
import { PUT as setCustomer } from "../projects/[id]/customer/route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

describe("/api/v1/customers (Ventas › Clientes)", () => {
  it("creates, lists, searches, changes and reads a customer, with their PDFs", async () => {
    const tenant = await createTestTenant();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { token: viewer } = await staffToken(tenant.id, "viewer");

    const created = await create(
      apiRequest(office, {
        method: "POST",
        body: { firstName: "Ana", surnames: "García", taxId: "12345678Z" },
      }),
    );
    expect(created.status).toBe(201);
    const { id, code } = await created.json();
    expect(code).toBe("CLI001");
    expect(
      await (
        await create(
          apiRequest(office, {
            method: "POST",
            body: { firstName: "Ana", taxId: "123" },
          }),
        )
      ).json(),
    ).toEqual({
      error: "invalid_tax_id",
    });
    expect(
      (
        await create(
          apiRequest(viewer, { method: "POST", body: { firstName: "Luis" } }),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await update(
          apiRequest(office, { method: "PATCH", body: { city: "Santander" } }),
          routeParams({ id }),
        )
      ).status,
    ).toBe(200);
    const listed = await (
      await list(apiRequest(viewer, { query: "?q=garc" }))
    ).json();
    expect(listed).toMatchObject([
      { id, code: "CLI001", city: "Santander", taxId: "12•••678Z" },
    ]);
    expect(
      await (await list(apiRequest(viewer, { query: "?q=nadie" }))).json(),
    ).toEqual([]);

    const form = new FormData();
    form.set(
      "file",
      new File(["%PDF-1.7 dni"], "dni.pdf", { type: "application/pdf" }),
    );
    const uploaded = await addFile(
      apiRequest(office, { method: "POST", body: form }),
      routeParams({ id }),
    );
    expect(uploaded.status).toBe(201);
    const { fileId } = await uploaded.json();
    const detail = await (
      await getOne(apiRequest(viewer), routeParams({ id }))
    ).json();
    expect(detail.events.map((e: { action: string }) => e.action)).toEqual([
      "file_added",
      "updated",
      "created",
    ]);
    const file = await getFile(apiRequest(viewer), routeParams({ id, fileId }));
    expect(file.status).toBe(200);
    expect(await file.text()).toBe("%PDF-1.7 dni");
  });

  it("sets up an app account (admins) and names a project's customer, giving it the account", async () => {
    const tenant = await createTestTenant();
    const { token: admin } = await staffToken(tenant.id, "admin");
    const { token: office } = await staffToken(tenant.id, "administration");
    const project = await createTestProject(tenant.id);
    const { id } = await (
      await create(
        apiRequest(office, { method: "POST", body: { firstName: "Ana" } }),
      )
    ).json();

    expect(
      (
        await appAccount(
          apiRequest(office, {
            method: "POST",
            body: { email: "ana@example.com", password: "S3cret-pass" },
          }),
          routeParams({ id }),
        )
      ).status,
    ).toBe(403);
    const made = await appAccount(
      apiRequest(admin, {
        method: "POST",
        body: { email: "ana@example.com", password: "S3cret-pass" },
      }),
      routeParams({ id }),
    );
    expect(made.status).toBe(201);
    const { userId } = await made.json();

    expect(
      (
        await setCustomer(
          apiRequest(office, { method: "PUT", body: { customerId: id } }),
          routeParams({ id: project.id }),
        )
      ).status,
    ).toBe(200);
    const detail = await (
      await getOne(apiRequest(office), routeParams({ id }))
    ).json();
    expect(detail).toMatchObject({
      app: "active",
      appAccount: { userId },
      projects: [{ id: project.id }],
    });
    expect(
      await (
        await setCustomer(
          apiRequest(office, { method: "PUT", body: { customerId: "nope" } }),
          routeParams({ id: project.id }),
        )
      ).json(),
    ).toEqual({
      error: "customer_not_found",
    });
  });

  it("is the tenant's own", async () => {
    const tenant = await createTestTenant();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { id } = await (
      await create(
        apiRequest(office, { method: "POST", body: { firstName: "Ana" } }),
      )
    ).json();
    const other = await createTestTenant();
    const { token: stranger } = await staffToken(other.id, "admin");
    expect(
      (await getOne(apiRequest(stranger), routeParams({ id }))).status,
    ).toBe(404);
    expect(
      (
        await update(
          apiRequest(stranger, { method: "PATCH", body: { city: "x" } }),
          routeParams({ id }),
        )
      ).status,
    ).toBe(404);
    expect(await (await list(apiRequest(stranger))).json()).toEqual([]);
    expect((await list(apiRequest(null))).status).toBe(401);
  });
});
