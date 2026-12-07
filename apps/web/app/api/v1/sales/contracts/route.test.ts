import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase } from "@repo/db/testing";
import { files } from "@repo/core/testing";
import { apiRequest, routeParams, seededObraProject, staffToken } from "../../../../../test/api";
import { GET as list } from "./route";
import { GET as getOne } from "./[contractId]/route";
import { POST as addFile } from "./[contractId]/files/route";
import { GET as getFile } from "./[contractId]/files/[fileId]/route";
import { POST as signed } from "./[contractId]/signed/route";
import { POST as generate } from "../../projects/[id]/contract/route";
import { GET as invoiceable } from "../invoiceable/route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

const pdf = () => new File(["%PDF-1.4 firmado"], "firmado.pdf", { type: "application/pdf" });

describe("/api/v1 sales: contracts", () => {
  it("generates from the accepted revision, keeps the signed copy and confirms the signatures", async () => {
    const { tenant, project } = await seededObraProject();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { token: tech } = await staffToken(tenant.id, "manager");
    const { token: viewer } = await staffToken(tenant.id, "viewer");

    expect((await generate(apiRequest(viewer, { method: "POST" }), routeParams({ id: project.id }))).status).toBe(403);
    // A manager generates it too, as an admin (CV-01).
    const created = await generate(apiRequest(tech, { method: "POST" }), routeParams({ id: project.id }));
    expect(created.status).toBe(201);
    const { contractId } = await created.json();
    const items = (await (await list(apiRequest(tech))).json()).items;
    expect(items.find((i: { projectId: string }) => i.projectId === project.id).contract).toMatchObject({
      id: contractId,
      status: "pending_signature",
    });

    const form = new FormData();
    form.set("kind", "signed");
    form.set("file", pdf());
    expect(
      (await addFile(apiRequest(office, { method: "POST", body: form }), routeParams({ contractId }))).status,
    ).toBe(201);
    const refused = await signed(
      apiRequest(office, { method: "POST", body: { companySigned: true } }),
      routeParams({ contractId }),
    );
    expect(await refused.json()).toEqual({ error: "missing_fields" });
    expect(
      (
        await signed(
          apiRequest(office, {
            method: "POST",
            body: { companySigned: true, clientSigned: true },
          }),
          routeParams({ contractId }),
        )
      ).status,
    ).toBe(200);

    const detail = await (await getOne(apiRequest(tech), routeParams({ contractId }))).json();
    expect(detail.status).toBe("signed");
    const word = detail.files.find((f: { kind: string }) => f.kind === "word");
    expect((await getFile(apiRequest(tech), routeParams({ contractId, fileId: word.id }))).status).toBe(200);

    const other = await seededObraProject();
    const { token: stranger } = await staffToken(other.tenant.id, "administration");
    expect((await getOne(apiRequest(stranger), routeParams({ contractId }))).status).toBe(404);
  });

  it("lists every obra's hitos met and not invoiced", async () => {
    const { tenant } = await seededObraProject();
    const { token: viewer } = await staffToken(tenant.id, "viewer");
    const response = await invoiceable(apiRequest(viewer));
    expect(response.status).toBe(200);
    expect(Array.isArray((await response.json()).hitos)).toBe(true);
  });
});
