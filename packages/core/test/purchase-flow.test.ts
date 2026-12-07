import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db } from "@repo/db";
import {
  budgetService,
  projectsService,
  purchaseFlowService as svc,
  purchasingService,
  subcontractorsService,
  supplierQuotesService as quotes,
  type Ctx,
  type PurchaseFlowRow,
} from "../src";
import { framerDraft } from "./budget-fixture";

vi.mock("../src/storage", () => import("../src/testing"));

const company = (overrides: Record<string, unknown> = {}) => ({
  kind: "company",
  legalName: "Perfiles Norte S.L.",
  taxId: "B39123450",
  address: "Polígono Raos 4",
  postalCode: "39600",
  city: "Maliaño",
  ...overrides,
});

/** A tenant with an obra (accepted budget of chapters 01–04), two suppliers, an admin, Administración and a viewer. */
async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: Ctx["role"]): Promise<Ctx> => ({ tenantId: tenant.id, userId: (await createTestUser(tenant.id, { role: r })).id, role: r });
  const admin = await role("admin");
  const office = await role("administration");
  const viewer = await role("viewer");
  const obra = async (ref: string) => {
    const project = await createTestProject(tenant.id, { ref });
    const { revisionId } = await framerDraft(admin, project.id, ["01", "02", "03", "04"]);
    await budgetService.acceptRevision(admin, project.id, revisionId, {}, { unissued: true });
    const form = await purchasingService.getPurchaseForm(admin, project.id);
    return { project, lineage: (code: string) => form.chapters.find((c) => c.code === code)!.lines[0]!.lineageId };
  };
  const { id: supplierA } = await subcontractorsService.createSubcontractor(admin, company());
  const { id: supplierB } = await subcontractorsService.createSubcontractor(admin, company({ legalName: "Aceros Meseta S.L.", taxId: "B39654322" }));
  return { tenant, admin, office, viewer, obra, supplierA, supplierB };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** A request saved without its documents (the flag aside, as any other). */
const ask = (s: Setup, projectId: string, input: Record<string, unknown>) =>
  quotes.createQuote(s.office, projectId, { subcontractorId: s.supplierA, kind: "subcontract", requestedOn: "2026-11-02", saveIncomplete: true, ...input });

/**
 * One obra with a purchase at every stage:
 * EST asked (no offer yet) · CIM with two offers waiting · ENV's offer approved (its order pending) ·
 * CUB cancelled · PED placed by hand, late · PED cancelled by hand.
 */
async function flowOf(s: Setup) {
  const { project, lineage } = await s.obra("VTH-26-001");
  const est = await ask(s, project.id, { subjectCode: "EST", subject: "Estructura LSF" });
  const cim = await ask(s, project.id, { subjectCode: "CIM", subject: "Cimentación", subcontractorId: s.supplierB });
  await quotes.registerOffer(s.office, cim.quoteId, { receivedOn: "2026-11-05", lines: [{ lineageId: lineage("01"), amountCents: 400_000 }] });
  await quotes.registerOffer(s.office, cim.quoteId, { receivedOn: "2026-11-09", lines: [{ lineageId: lineage("01"), amountCents: 350_000 }, { lineageId: lineage("02"), amountCents: 25_000 }] });
  const env = await ask(s, project.id, { subjectCode: "ENV", subject: "Envolvente" });
  const envOffer = await quotes.registerOffer(s.office, env.quoteId, { receivedOn: "2026-11-06", lines: [{ lineageId: lineage("03"), amountCents: 900_000 }] });
  const approved = await quotes.approveOffer(s.admin, envOffer.offerId);
  const cub = await ask(s, project.id, { subjectCode: "CUB", subject: "Cubierta" });
  await quotes.cancelQuote(s.office, cub.quoteId);
  const placed = await purchasingService.createPurchase(s.admin, project.id, {
    kind: "material",
    subcontractorId: s.supplierA,
    description: "Paneles sándwich",
    status: "ordered",
    orderedOn: "2026-11-01",
    expectedOn: "2026-11-10",
    lines: [{ lineageId: lineage("04"), amountCents: 120_050 }],
  });
  const dropped = await purchasingService.createPurchase(s.admin, project.id, {
    kind: "material",
    subcontractorId: s.supplierB,
    description: "Tornillería",
    lines: [{ lineageId: lineage("04"), amountCents: 5_000 }],
  });
  await purchasingService.setPurchaseStatus(s.admin, dropped.orderId, { status: "cancelled" });
  return { project, lineage, est, cim, env, envOffer, approved, cub, placed, dropped };
}

const byId = (rows: PurchaseFlowRow[]) => new Map(rows.map((r) => [r.id, r]));

beforeEach(async () => {
  await resetDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

describe("the purchase flow", () => {
  it("shows each purchase once, at its stage, with its amount without VAT", async () => {
    const s = await setup();
    const f = await flowOf(s);
    const flow = await svc.listPurchaseFlow(s.viewer);

    expect(flow.stageCounts).toEqual({ all: 6, requested: 1, offer_received: 1, order_pending: 1, ordered: 1, cancelled: 2 });
    expect(flow.paging).toEqual({ page: 1, limit: 5000, total: 6, pages: 1 });
    const rows = byId(flow.rows);
    expect(rows.get(f.est.quoteId)).toMatchObject({
      source: "quote",
      stage: "requested",
      subject: "EST · Estructura LSF",
      supplierName: "Perfiles Norte S.L.",
      kind: "subcontract",
      projectRef: "VTH-26-001",
      offers: 0,
      amountCents: null,
      requestedOn: "2026-11-02",
      stageOn: "2026-11-02",
    });
    // Two offers waiting: the latest one's amount, on the day it came.
    expect(rows.get(f.cim.quoteId)).toMatchObject({ source: "quote", stage: "offer_received", offers: 2, amountCents: 375_000, stageOn: "2026-11-09", supplierName: "Aceros Meseta S.L." });
    // The approved offer's request is its order now, at «Pedido en tramitación».
    expect(rows.has(f.env.quoteId)).toBe(false);
    expect(rows.get(f.approved.orderId)).toMatchObject({
      source: "order",
      stage: "order_pending",
      quoteId: f.env.quoteId,
      // Suppliers are numbered as their first offer comes: B, then A.
      offerCode: "ENV-PRV002-003",
      orderNumber: f.approved.number,
      orderStatus: "pending",
      amountCents: 900_000,
      requestedOn: "2026-11-02",
    });
    expect(rows.get(f.cub.quoteId)).toMatchObject({ source: "quote", stage: "cancelled" });
    expect(rows.get(f.placed.orderId)).toMatchObject({
      source: "order",
      stage: "ordered",
      orderStatus: "ordered",
      subject: "Paneles sándwich",
      quoteId: null,
      offerCode: null,
      requestedOn: null,
      amountCents: 120_050,
      stageOn: "2026-11-01",
      lateDays: 10,
    });
    expect(rows.get(f.dropped.orderId)).toMatchObject({ stage: "cancelled", orderStatus: "cancelled", lateDays: null });
    expect(flow.suppliers.map((x) => x.name)).toEqual(["Aceros Meseta S.L.", "Perfiles Norte S.L."]);
    expect(flow.projects.map((p) => p.ref)).toEqual(["VTH-26-001"]);
  });

  it("puts the request back at «Oferta recibida» when its order is cancelled, the order staying as cancelled", async () => {
    const s = await setup();
    const f = await flowOf(s);
    await purchasingService.setPurchaseStatus(s.admin, f.approved.orderId, { status: "cancelled" });
    const rows = byId((await svc.listPurchaseFlow(s.admin)).rows);
    expect(rows.get(f.env.quoteId)).toMatchObject({ stage: "offer_received", offers: 1, amountCents: 900_000 });
    // Its offer let go of it: its description still names the offer.
    expect(rows.get(f.approved.orderId)).toMatchObject({ stage: "cancelled", quoteId: null, subject: "ENV-PRV002-003 · Envolvente" });
  });

  it("keeps a request with offers still waiting beside the order one of its offers made", async () => {
    const s = await setup();
    const f = await flowOf(s);
    await quotes.registerOffer(s.office, f.env.quoteId, { receivedOn: "2026-11-12", lines: [{ lineageId: f.lineage("02"), amountCents: 10_000 }] });
    const rows = byId((await svc.listPurchaseFlow(s.admin)).rows);
    expect(rows.get(f.env.quoteId)).toMatchObject({ stage: "offer_received", offers: 1, amountCents: 10_000 });
    expect(rows.get(f.approved.orderId)).toMatchObject({ stage: "order_pending" });
  });

  it("filters by stage, obra, supplier, kind and text, counting the stages under the other filters", async () => {
    const s = await setup();
    const f = await flowOf(s);
    const other = await s.obra("VTH-26-002");
    const elsewhere = await ask(s, other.project.id, { subjectCode: "EST", subject: "Estructura LSF" });

    const stage = await svc.listPurchaseFlow(s.admin, { stage: "cancelled" });
    expect(stage.rows.map((r) => r.id).sort()).toEqual([f.cub.quoteId, f.dropped.orderId].sort());
    expect(stage.paging.total).toBe(2);
    expect(stage.stageCounts.all).toBe(7);

    const obra = await svc.listPurchaseFlow(s.admin, { projectId: other.project.id });
    expect(obra.rows.map((r) => r.id)).toEqual([elsewhere.quoteId]);
    expect(obra.stageCounts).toEqual({ all: 1, requested: 1, offer_received: 0, order_pending: 0, ordered: 0, cancelled: 0 });

    const supplier = await svc.listPurchaseFlow(s.admin, { supplierId: s.supplierB, stage: "all" });
    expect(supplier.rows.map((r) => r.id).sort()).toEqual([f.cim.quoteId, f.dropped.orderId].sort());

    const kind = await svc.listPurchaseFlow(s.admin, { kind: "material" });
    expect(kind.rows.map((r) => r.id).sort()).toEqual([f.placed.orderId, f.dropped.orderId].sort());
    // Late deliveries, as the project list's reason links to them.
    const late = await svc.listPurchaseFlow(s.admin, { late: "1" });
    expect(late.rows.map((r) => r.id)).toEqual([f.placed.orderId]);
    expect(late.stageCounts).toEqual({ all: 1, requested: 0, offer_received: 0, order_pending: 0, ordered: 1, cancelled: 0 });

    // The text: an order's number as shown, an offer's code, the subject, the obra.
    const label = `PED-${String((await purchasingService.getPurchase(s.admin, f.placed.orderId)).number).padStart(3, "0")}`;
    expect((await svc.listPurchaseFlow(s.admin, { q: label })).rows.map((r) => r.id)).toEqual([f.placed.orderId]);
    expect((await svc.listPurchaseFlow(s.admin, { q: "env-prv" })).rows.map((r) => r.id)).toEqual([f.approved.orderId]);
    expect((await svc.listPurchaseFlow(s.admin, { q: "cimentación" })).rows.map((r) => r.id)).toEqual([f.cim.quoteId]);
    expect((await svc.listPurchaseFlow(s.admin, { q: "26-002" })).rows.map((r) => r.id)).toEqual([elsewhere.quoteId]);
    // A % is a percent sign, not "anything".
    expect((await svc.listPurchaseFlow(s.admin, { q: "%" })).rows).toEqual([]);
  });

  it("pages the rows in the database, newest stage first, the counts for the whole set", async () => {
    const s = await setup();
    await flowOf(s);
    const all = (await svc.listPurchaseFlow(s.admin)).rows;
    const days = all.map((r) => r.stageOn);
    expect(days).toEqual([...days].sort().reverse());

    const second = await svc.listPurchaseFlow(s.admin, { page: 2, limit: 4 });
    expect(second.paging).toEqual({ page: 2, limit: 4, total: 6, pages: 2 });
    expect(second.rows.map((r) => r.id)).toEqual(all.slice(4).map((r) => r.id));
    expect(second.stageCounts.all).toBe(6);
    const past = await svc.listPurchaseFlow(s.admin, { page: 9, limit: 4 });
    expect(past.rows).toEqual([]);

    expect((await svc.listAllPurchaseFlow(s.admin, { stage: "cancelled" })).length).toBe(2);
  });

  it("refuses a stage, kind or page it doesn't know", async () => {
    const s = await setup();
    await expect(svc.listPurchaseFlow(s.admin, { stage: "approved" })).rejects.toMatchObject({ code: "invalid_input", status: 400 });
    await expect(svc.listPurchaseFlow(s.admin, { kind: "service" })).rejects.toMatchObject({ code: "invalid_input", status: 400 });
    await expect(svc.listPurchaseFlow(s.admin, { page: "0" })).rejects.toMatchObject({ code: "invalid_page", status: 400 });
    // "", null and "all" are every stage.
    expect((await svc.listPurchaseFlow(s.admin, { stage: "", kind: null })).paging.total).toBe(0);
  });

  it("is the tenant's own, and leaves out a deleted obra's purchases", async () => {
    const s = await setup();
    const f = await flowOf(s);
    const stranger = await setup();
    const theirs = await stranger.obra("VTH-99-001");
    await ask(stranger, theirs.project.id, { subjectCode: "EST", subject: "Ajena" });

    const mine = await svc.listPurchaseFlow(s.admin);
    expect(mine.stageCounts.all).toBe(6);
    expect(mine.rows.every((r) => r.projectId === f.project.id)).toBe(true);
    expect(mine.suppliers.map((x) => x.id).sort()).toEqual([s.supplierA, s.supplierB].sort());
    // Another tenant's obra named as a filter: nothing.
    expect((await svc.listPurchaseFlow(s.admin, { projectId: theirs.project.id })).rows).toEqual([]);
    expect((await svc.listPurchaseFlow(stranger.admin)).stageCounts.all).toBe(1);

    await projectsService.deleteProject(s.admin, f.project.id);
    const after = await svc.listPurchaseFlow(s.admin);
    expect(after.rows).toEqual([]);
    expect(after.stageCounts.all).toBe(0);
    expect(after.suppliers).toEqual([]);
    expect(after.projects).toEqual([]);
  });

  it("costs a fixed four statements, however many purchases there are", async () => {
    const s = await setup();
    const client = (db as unknown as { session: { client: Record<"unsafe", (...args: unknown[]) => unknown> } }).session.client;
    const sent = async () => {
      const statements = vi.spyOn(client, "unsafe");
      try {
        await svc.listPurchaseFlow(s.admin, { page: 1, limit: 50, q: "a", stage: "ordered" });
        return statements.mock.calls.length;
      } finally {
        statements.mockRestore();
      }
    };
    expect(await sent()).toBe(4);
    await flowOf(s);
    expect(await sent()).toBe(4);
  });
});
