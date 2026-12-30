import { unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDocument, createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db, projectExports } from "@repo/db";
import { files } from "@repo/core/testing";
import { apiRequest, clientToken, routeParams, staffToken } from "../../../../../../test/api";
import { GET } from "./route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

async function setup() {
  const tenant = await createTestTenant();
  const project = await createTestProject(tenant.id, { ref: "VTH-26-001" });
  const document = await createTestDocument(tenant.id, project.id, { title: "Licencia" });
  files.set(document.pathname, new Blob(["%PDF-1.7"]));
  return { tenant, project };
}

const get = (token: string | null, id: string, query = "") => GET(apiRequest(token, { query }), routeParams({ id }));

describe("GET /api/v1/projects/:id/export", () => {
  it("downloads the project as a ZIP, never cached", async () => {
    const { tenant, project } = await setup();
    const { token } = await staffToken(tenant.id, "admin");
    const response = await get(token, project.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename\*=UTF-8''VTH-26-001_\d{4}-\d\d-\d\d\.zip$/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(Object.keys(unzipSync(new Uint8Array(await response.arrayBuffer())))).toEqual(["datos.xlsx", "datos.json", "01 Documentos/Licencia.pdf", "LEEME.txt"]);
  });

  it("is for the tenant's admins: nobody else, and nothing is recorded", async () => {
    const { tenant, project } = await setup();
    for (const role of ["manager", "administration", "viewer"] as const) {
      const { token } = await staffToken(tenant.id, role);
      const response = await get(token, project.id);
      expect([response.status, await response.json()]).toEqual([403, { error: "forbidden" }]);
    }
    const client = await createTestUser(tenant.id, { role: "client" });
    expect((await get(await clientToken(tenant.id, client.id, client.email), project.id)).status).toBe(401);
    expect((await get(null, project.id)).status).toBe(401);
    const stranger = await staffToken((await createTestTenant()).id, "admin");
    const response = await get(stranger.token, project.id);
    expect([response.status, await response.json()]).toEqual([404, { error: "project_not_found" }]);
    expect(await db.$count(projectExports)).toBe(0);
  });

  it("names the ZIP as asked", async () => {
    const { tenant, project } = await setup();
    const { token } = await staffToken(tenant.id, "admin");
    const response = await get(token, project.id, `?part=1&name=${encodeURIComponent("Casa Muñoz & hijos")}`);
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename*=UTF-8''${encodeURIComponent("Casa Muñoz & hijos")}.zip`);
    await response.arrayBuffer();
  });

  it("refuses a part there isn't", async () => {
    const { tenant, project } = await setup();
    const { token } = await staffToken(tenant.id, "admin");
    const response = await get(token, project.id, "?part=2");
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid_input" }]);
  });
});
