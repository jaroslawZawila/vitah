import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { apiRequest, clientToken, routeParams, staffToken } from "../../../../../test/api";
import { GET as settings } from "../../../mobile/settings/route";
import { GET as list } from "../route";
import { PATCH } from "./route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));

beforeEach(resetDatabase);

async function setup() {
  const tenant = await createTestTenant();
  const { token } = await staffToken(tenant.id, "admin");
  const client = await createTestUser(tenant.id, { role: "client" });
  return { tenant, token, client };
}

const patch = (token: string | null, id: string, body: unknown) =>
  PATCH(apiRequest(token, { method: "PATCH", body }), routeParams({ id }));

describe("PATCH /api/v1/clients/:id", () => {
  it("closes the account, which signs the app out, and opens it again", async () => {
    const { tenant, token, client } = await setup();
    const app = await clientToken(tenant.id, client.id, client.email);
    expect((await settings(apiRequest(app))).status).toBe(200);

    const closed = await patch(token, client.id, { active: false });
    expect(closed.status).toBe(200);
    expect(await closed.json()).toEqual({ id: client.id });
    expect(await (await list(apiRequest(token))).json()).toEqual([expect.objectContaining({ id: client.id, active: false })]);
    expect((await settings(apiRequest(app))).status).toBe(401);

    expect((await patch(token, client.id, { active: true })).status).toBe(200);
    expect(await (await list(apiRequest(token))).json()).toEqual([expect.objectContaining({ id: client.id, active: true })]);
  });

  it("refuses an `active` that isn't a boolean", async () => {
    const { token, client } = await setup();

    const response = await patch(token, client.id, { active: "no" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_active" });
  });

  it("is admins' only, and the tenant's own", async () => {
    const { tenant, client } = await setup();
    const { token: manager } = await staffToken(tenant.id, "manager");
    const { token: stranger } = await staffToken((await createTestTenant()).id, "admin");

    expect((await patch(manager, client.id, { active: false })).status).toBe(403);
    expect((await patch(stranger, client.id, { active: false })).status).toBe(404);
    expect((await patch(null, client.id, { active: false })).status).toBe(401);
  });
});
