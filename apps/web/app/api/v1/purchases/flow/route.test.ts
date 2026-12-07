import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { purchasingService, subcontractorsService, supplierQuotesService } from "@repo/core";
import { files } from "@repo/core/testing";
import { apiRequest, seededObraProject, staffToken } from "../../../../../test/api";
import { GET as flow } from "./route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

/** The seeded obra with a quote request waiting for its offer and an order placed by hand. */
async function setup() {
  const { tenant, project } = await seededObraProject();
  const admin = await createTestUser(tenant.id, { role: "admin" });
  const ctx = { tenantId: tenant.id, userId: admin.id, role: "admin" as const };
  const { id: supplierId } = await subcontractorsService.createSubcontractor(ctx, {
    kind: "company",
    legalName: "Perfiles Norte S.L.",
    taxId: "B39654322",
    address: "Barrio La Serna 7",
    postalCode: "39570",
    city: "Potes",
  });
  const form = await purchasingService.getPurchaseForm(ctx, project.id);
  const lineageId = form.chapters.find((c) => c.code === "06")!.lines[0]!.lineageId;
  const { quoteId } = await supplierQuotesService.createQuote(ctx, project.id, {
    subcontractorId: supplierId,
    kind: "subcontract",
    subjectCode: "EST",
    subject: "Estructura LSF",
    requestedOn: "2026-11-20",
    saveIncomplete: true,
  });
  const { orderId } = await purchasingService.createPurchase(ctx, project.id, {
    kind: "material",
    subcontractorId: supplierId,
    description: "Paneles",
    status: "ordered",
    lines: [{ lineageId, amountCents: 250_000 }],
  });
  return { tenant, project, quoteId, orderId };
}

describe("GET /api/v1/purchases/flow", () => {
  it("lists each purchase at its stage, paged and filtered, with the counts by stage", async () => {
    const { tenant, project, quoteId, orderId } = await setup();
    const { token } = await staffToken(tenant.id, "viewer");

    const all = await flow(apiRequest(token));
    expect(all.status).toBe(200);
    const body = await all.json();
    expect(body.stageCounts).toMatchObject({ all: 2, requested: 1, ordered: 1 });
    expect(body.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: "quote", id: quoteId, stage: "requested", subject: "EST · Estructura LSF", projectId: project.id }),
        expect.objectContaining({ source: "order", id: orderId, stage: "ordered", amountCents: 250_000 }),
      ]),
    );

    const page = await (await flow(apiRequest(token, { query: `?stage=requested&projectId=${project.id}&page=1&limit=10` }))).json();
    expect(page.rows.map((r: { id: string }) => r.id)).toEqual([quoteId]);
    expect(page.paging).toEqual({ page: 1, limit: 10, total: 1, pages: 1 });
    expect(page.stageCounts.all).toBe(2);

    const search = await (await flow(apiRequest(token, { query: "?q=paneles&kind=material" }))).json();
    expect(search.rows.map((r: { id: string }) => r.id)).toEqual([orderId]);
  });

  it("answers 400 to a stage or page it doesn't know", async () => {
    const tenant = await createTestTenant();
    const { token } = await staffToken(tenant.id);
    const stage = await flow(apiRequest(token, { query: "?stage=approved" }));
    expect(stage.status).toBe(400);
    expect(await stage.json()).toEqual({ error: "invalid_input" });
    const page = await flow(apiRequest(token, { query: "?page=0" }));
    expect(await page.json()).toEqual({ error: "invalid_page" });
  });

  it("is the caller's tenant's only, and needs a staff session", async () => {
    await setup();
    const other = await createTestTenant();
    const { token } = await staffToken(other.id);
    const body = await (await flow(apiRequest(token))).json();
    expect(body.rows).toEqual([]);
    expect(body.stageCounts.all).toBe(0);
    expect((await flow(apiRequest(null))).status).toBe(401);
  });
});
