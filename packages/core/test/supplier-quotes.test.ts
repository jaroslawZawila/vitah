import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db, eq, purchaseOrders, subcontractors, supplierOffers } from "@repo/db";
import {
  budgetService,
  purchasingService,
  subcontractorsService,
  supplierQuotesService as svc,
  type Ctx,
} from "../src";
import { files } from "../src/testing";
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

const pdf = (name = "oferta.pdf") => new File(["%PDF-1.4 oferta"], name, { type: "application/pdf" });
const eml = (name = "correo.eml") =>
  new File(["From: compras@example.com\r\nSubject: Oferta\r\n\r\nHola"], name, {
    type: "message/rfc822",
  });

/** An obra with an accepted budget of chapters 01–03 (one line each), two suppliers, and the three roles. */
async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: Ctx["role"]): Promise<Ctx> => ({
    tenantId: tenant.id,
    userId: (await createTestUser(tenant.id, { role: r })).id,
    role: r,
  });
  const admin = await role("admin");
  const office = await role("administration");
  const tech = await role("manager");
  const viewer = await role("viewer");
  const project = await createTestProject(tenant.id);
  const { revisionId } = await framerDraft(admin, project.id, ["01", "02", "03"]);
  await budgetService.acceptRevision(admin, project.id, revisionId, {}, { unissued: true });
  const { id: supplierA } = await subcontractorsService.createSubcontractor(admin, company());
  const { id: supplierB } = await subcontractorsService.createSubcontractor(
    admin,
    company({ legalName: "Aceros Meseta S.L.", taxId: "B39654322" }),
  );
  const form = await purchasingService.getPurchaseForm(admin, project.id);
  const lineage = (code: string) => form.chapters.find((c) => c.code === code)!.lines[0]!.lineageId;
  return {
    tenant,
    admin,
    office,
    tech,
    viewer,
    project,
    supplierA,
    supplierB,
    lineage,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const quote = (s: Setup, overrides: Record<string, unknown> = {}) => ({
  subcontractorId: s.supplierA,
  kind: "subcontract",
  subjectCode: "est",
  subject: "Estructura LSF",
  requestedOn: "2026-11-02",
  ...overrides,
});

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

describe("quote requests", () => {
  it("are made by Administración with their PDF and e-mail, the subject code in capitals", async () => {
    const s = await setup();
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    const detail = await svc.getQuote(s.viewer, quoteId);
    expect(detail).toMatchObject({
      subjectCode: "EST",
      status: "pending",
      incompleteDocs: false,
      pdfs: 1,
      emails: 1,
    });
    expect(detail.files.map((f) => f.kind).sort()).toEqual(["email", "pdf"]);
    expect(detail.events[0]).toMatchObject({ action: "created" });
  });

  it("refuse a missing PDF or e-mail unless saved anyway, which flags them", async () => {
    const s = await setup();
    await expect(svc.createQuote(s.office, s.project.id, quote(s), [eml()])).rejects.toMatchObject({
      code: "missing_documents",
      status: 400,
    });
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s, { saveIncomplete: true }), [eml()]);
    expect(await svc.getQuote(s.office, quoteId)).toMatchObject({
      incompleteDocs: true,
      status: "pending",
    });
  });

  it("refuse a file that is not what its name says", async () => {
    const s = await setup();
    const fake = new File(["not a pdf"], "oferta.pdf");
    await expect(svc.createQuote(s.office, s.project.id, quote(s), [fake, eml()])).rejects.toMatchObject({
      code: "invalid_file_type",
    });
    await expect(
      svc.createQuote(s.office, s.project.id, quote(s), [new File(["x"], "plano.dwg"), eml()]),
    ).rejects.toMatchObject({ code: "invalid_file_type" });
  });

  it("are not a viewer's to make", async () => {
    const s = await setup();
    await expect(svc.createQuote(s.viewer, s.project.id, quote(s), [pdf(), eml()])).rejects.toMatchObject({
      status: 403,
    });
  });

  it("are a manager's to make, add files to, register offers on and cancel too, as an admin's (CV-01)", async () => {
    const s = await setup();
    const { quoteId } = await svc.createQuote(s.tech, s.project.id, quote(s), [pdf(), eml()]);
    await svc.addQuoteFiles(s.tech, quoteId, [pdf("anexo.pdf")]);
    const { offerId } = await svc.registerOffer(s.tech, quoteId, {
      receivedOn: "2026-11-10",
      lines: [{ lineageId: s.lineage("01"), amountCents: 1_000 }],
    });
    await svc.cancelOffer(s.tech, offerId, { note: "Sin stock" });
    await svc.cancelQuote(s.tech, quoteId, { note: "Ya no se necesita" });
    expect((await svc.getQuote(s.tech, quoteId)).status).toBe("cancelled");
  });

  it("take only a supplier of the tenant", async () => {
    const s = await setup();
    const other = await setup();
    await expect(
      svc.createQuote(s.office, s.project.id, quote(s, { subcontractorId: other.supplierA }), [pdf(), eml()]),
    ).rejects.toMatchObject({ code: "unknown_supplier" });
  });

  it("are the tenant's: another tenant sees none of them", async () => {
    const s = await setup();
    const other = await setup();
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    await expect(svc.getQuote(other.office, quoteId)).rejects.toMatchObject({
      status: 404,
    });
    expect((await svc.listQuotes(other.office)).quotes).toEqual([]);
    await expect(svc.addQuoteFiles(other.office, quoteId, [pdf()])).rejects.toMatchObject({ status: 404 });
  });

  it("are made once per idempotency key", async () => {
    const s = await setup();
    const input = quote(s, { idempotencyKey: crypto.randomUUID() });
    const first = await svc.createQuote(s.office, s.project.id, input, [pdf(), eml()]);
    const again = await svc.createQuote(s.office, s.project.id, input, [pdf(), eml()]);
    expect(again).toEqual(first);
    expect((await svc.listQuotes(s.office)).quotes).toHaveLength(1);
  });

  it("keep a file once in a folder, however often it is added (CV-04)", async () => {
    const s = await setup();
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s, { saveIncomplete: true }), [eml()]);
    const plan = new File(["%PDF-1.4 plano"], "plano.pdf", { type: "application/pdf" });
    expect(await svc.addQuoteFiles(s.office, quoteId, [pdf(), plan])).toEqual({ files: 2 });
    // Sent again (a resend), and twice at once (a double click): the same answer, nothing new.
    expect(await svc.addQuoteFiles(s.office, quoteId, [pdf(), plan])).toEqual({ files: 2 });
    await Promise.all([svc.addQuoteFiles(s.office, quoteId, [plan]), svc.addQuoteFiles(s.office, quoteId, [plan])]);
    // The e-mail already there is skipped, the new PDF kept; the same file twice in one upload counts once.
    const other = new File(["%PDF-1.4 otro"], "otro.pdf", { type: "application/pdf" });
    expect(await svc.addQuoteFiles(s.office, quoteId, [eml(), other, other])).toEqual({ files: 2 });
    const detail = await svc.getQuote(s.office, quoteId);
    expect(detail.files.map((f) => f.filename).sort()).toEqual(["correo.eml", "oferta.pdf", "otro.pdf", "plano.pdf"]);
    expect(detail.events.filter((e) => e.action === "files_added")).toHaveLength(2);
    // An offer's folder is its own: the same PDF goes in it too.
    const { offerId } = await svc.registerOffer(s.office, quoteId, {
      receivedOn: "2026-11-10",
      lines: [{ lineageId: s.lineage("01"), amountCents: 1_000 }],
    });
    expect(await svc.addQuoteFiles(s.office, quoteId, [pdf()], offerId)).toEqual({ files: 1 });
    expect(await svc.addQuoteFiles(s.office, quoteId, [pdf()], offerId)).toEqual({ files: 1 });
    expect((await svc.getQuote(s.office, quoteId)).files).toHaveLength(5);
    // Every copy not kept left storage again.
    expect(files.size).toBe(5);
  });
});

describe("offers received", () => {
  it("are coded SUBJECT-PRVnnn-NNN, numbered per obra and never reused", async () => {
    const s = await setup();
    const { quoteId: a } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    const { quoteId: b } = await svc.createQuote(
      s.office,
      s.project.id,
      quote(s, { subcontractorId: s.supplierB, subjectCode: "CIM" }),
      [pdf(), eml()],
    );
    const first = await svc.registerOffer(s.office, a, {
      receivedOn: "2026-11-10",
      lines: [{ lineageId: s.lineage("01"), amountCents: 76_000 }],
    });
    const second = await svc.registerOffer(s.office, b, {
      receivedOn: "2026-11-11",
      lines: [{ lineageId: s.lineage("02"), amountCents: 50_000 }],
    });
    expect(first.code).toBe("EST-PRV001-001");
    expect(second.code).toBe("CIM-PRV002-002");
    await svc.cancelOffer(s.office, second.offerId, { note: "Duplicada" });
    const third = await svc.registerOffer(s.office, b, {
      receivedOn: "2026-11-12",
      lines: [{ lineageId: s.lineage("02"), amountCents: 49_000 }],
    });
    expect(third.code).toBe("CIM-PRV002-003");
    expect((await svc.getQuote(s.office, a)).status).toBe("offer_received");
    // The supplier keeps its number.
    const [row] = await db
      .select({ n: subcontractors.supplierNumber })
      .from(subcontractors)
      .where(eq(subcontractors.id, s.supplierA));
    expect(row!.n).toBe(1);
  });

  it("number a company from before the codes at its first offer, after the tenant's last", async () => {
    const s = await setup();
    // As a company created before every company had a number.
    await db.update(subcontractors).set({ supplierNumber: null }).where(eq(subcontractors.id, s.supplierA));
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    const offer = (receivedOn: string) =>
      svc.registerOffer(s.office, quoteId, { receivedOn, lines: [{ lineageId: s.lineage("01"), amountCents: 76_000 }] });
    const first = await offer("2026-11-10");
    expect(first.code).toBe("EST-PRV003-001");
    // And keeps it.
    expect((await offer("2026-11-11")).code).toBe("EST-PRV003-002");
  });

  it("split their amount across the obra's budget lines, each once", async () => {
    const s = await setup();
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    const { offerId } = await svc.registerOffer(s.office, quoteId, {
      receivedOn: "2026-11-10",
      lines: [
        { lineageId: s.lineage("01"), amountCents: 63_000 },
        { lineageId: s.lineage("02"), amountCents: 8_200 },
      ],
    });
    const offer = (await svc.getQuote(s.office, quoteId)).offers.find((o) => o.id === offerId)!;
    expect(offer.amountCents).toBe(71_200);
    expect(offer.lines.map((l) => l.chapterCode)).toEqual(["01", "02"]);
    await expect(
      svc.registerOffer(s.office, quoteId, {
        receivedOn: "2026-11-10",
        lines: [{ lineageId: "nope", amountCents: 1 }],
      }),
    ).rejects.toMatchObject({ code: "unknown_line" });
    await expect(
      svc.registerOffer(s.office, quoteId, {
        receivedOn: "2026-11-10",
        lines: [
          { lineageId: s.lineage("01"), amountCents: 1 },
          { lineageId: s.lineage("01"), amountCents: 2 },
        ],
      }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      svc.registerOffer(s.office, quoteId, {
        receivedOn: "2026-11-10",
        lines: [],
      }),
    ).rejects.toMatchObject({ code: "missing_fields" });
  });

  it("can't be registered on a cancelled request, and a request with a live offer can't be cancelled", async () => {
    const s = await setup();
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    const { offerId } = await svc.registerOffer(s.office, quoteId, {
      receivedOn: "2026-11-10",
      lines: [{ lineageId: s.lineage("01"), amountCents: 1_000 }],
    });
    await expect(svc.cancelQuote(s.office, quoteId)).rejects.toMatchObject({
      code: "invalid_state",
    });
    await svc.cancelOffer(s.office, offerId);
    await svc.cancelQuote(s.office, quoteId, { note: "No hace falta" });
    await expect(
      svc.registerOffer(s.office, quoteId, {
        receivedOn: "2026-11-10",
        lines: [{ lineageId: s.lineage("01"), amountCents: 1 }],
      }),
    ).rejects.toMatchObject({ code: "invalid_state" });
  });
});

describe("approving an offer", () => {
  async function offered(s: Setup) {
    const { quoteId } = await svc.createQuote(s.office, s.project.id, quote(s), [pdf(), eml()]);
    const a = await svc.registerOffer(s.office, quoteId, {
      receivedOn: "2026-11-10",
      lines: [{ lineageId: s.lineage("01"), amountCents: 76_000 }],
    });
    const { quoteId: other } = await svc.createQuote(
      s.office,
      s.project.id,
      quote(s, { subcontractorId: s.supplierB }),
      [pdf(), eml()],
    );
    const b = await svc.registerOffer(s.office, other, {
      receivedOn: "2026-11-11",
      lines: [{ lineageId: s.lineage("01"), amountCents: 83_500 }],
    });
    return { a, b };
  }

  it("is the técnico's: it makes the pending order, with the offer's lines contracted in full", async () => {
    const s = await setup();
    const { a, b } = await offered(s);
    const { orderId } = await svc.approveOffer(s.tech, a.offerId);
    const order = await purchasingService.getPurchase(s.admin, orderId);
    expect(order).toMatchObject({
      status: "pending",
      subcontractorId: s.supplierA,
      kind: "subcontract",
      amountCents: 76_000,
    });
    expect(order.description).toContain("EST-PRV001-001");
    const [line] = order.lines;
    expect(line).toMatchObject({ amountCents: 76_000, closesLine: true });
    // The other offer is not rejected.
    const offers = (await svc.listProjectOffers(s.tech, s.project.id)).offers;
    expect(offers.find((o) => o.id === b.offerId)!.status).toBe("received");
    expect(offers.find((o) => o.id === a.offerId)).toMatchObject({
      status: "approved",
      order: { id: orderId, status: "pending" },
    });
  });

  it("is never Administración's nor a viewer's", async () => {
    const s = await setup();
    const { a } = await offered(s);
    await expect(svc.approveOffer(s.office, a.offerId)).rejects.toMatchObject({
      status: 403,
    });
    await expect(svc.approveOffer(s.viewer, a.offerId)).rejects.toMatchObject({
      status: 403,
    });
  });

  it("makes one order however often it is sent", async () => {
    const s = await setup();
    const { a } = await offered(s);
    const first = await svc.approveOffer(s.tech, a.offerId);
    const again = await svc.approveOffer(s.tech, a.offerId);
    expect(again).toEqual(first);
    expect(await db.select().from(purchaseOrders).where(eq(purchaseOrders.projectId, s.project.id))).toHaveLength(1);
  });

  it("refuses a second offer on a line already approved", async () => {
    const s = await setup();
    const { a, b } = await offered(s);
    await svc.approveOffer(s.tech, a.offerId);
    await expect(svc.approveOffer(s.tech, b.offerId)).rejects.toMatchObject({
      code: "line_taken",
      status: 409,
    });
    expect(await db.select().from(purchaseOrders).where(eq(purchaseOrders.projectId, s.project.id))).toHaveLength(1);
  });

  it("approves only one of two offers on the same line sent at the same time", async () => {
    const s = await setup();
    const { a, b } = await offered(s);
    const outcomes = await Promise.allSettled([
      svc.approveOffer(s.tech, a.offerId),
      svc.approveOffer(s.admin, b.offerId),
    ]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find((o) => o.status === "rejected")).toMatchObject({ reason: { code: "line_taken" } });
    expect(await db.select().from(purchaseOrders).where(eq(purchaseOrders.projectId, s.project.id))).toHaveLength(1);
  });

  it("refuses a cancelled offer", async () => {
    const s = await setup();
    const { a } = await offered(s);
    await svc.cancelOffer(s.office, a.offerId);
    await expect(svc.approveOffer(s.tech, a.offerId)).rejects.toMatchObject({
      code: "offer_not_received",
    });
  });

  it("comes back when its order is cancelled, so it or another can be approved again", async () => {
    const s = await setup();
    const { a, b } = await offered(s);
    const { orderId } = await svc.approveOffer(s.tech, a.offerId);
    await purchasingService.setPurchaseStatus(s.admin, orderId, {
      status: "cancelled",
    });
    const [offer] = await db.select().from(supplierOffers).where(eq(supplierOffers.id, a.offerId));
    expect(offer).toMatchObject({ status: "received", orderId: null });
    await svc.approveOffer(s.tech, b.offerId);
  });

  describe("when its cancelled order is reactivated", () => {
    async function cancelledOrder(s: Setup) {
      const offers = await offered(s);
      const { orderId } = await svc.approveOffer(s.tech, offers.a.offerId);
      await purchasingService.setPurchaseStatus(s.admin, orderId, { status: "cancelled" });
      return { ...offers, orderId };
    }
    const offerRow = async (offerId: string) =>
      (await db.select().from(supplierOffers).where(eq(supplierOffers.id, offerId)))[0]!;
    const orderCount = async (s: Setup) =>
      (await db.select().from(purchaseOrders).where(eq(purchaseOrders.projectId, s.project.id))).length;

    it("is approved into it again, so it can't be approved into a second order", async () => {
      const s = await setup();
      const { a, orderId } = await cancelledOrder(s);
      await purchasingService.setPurchaseStatus(s.admin, orderId, { status: "pending" });
      expect(await offerRow(a.offerId)).toMatchObject({ status: "approved", orderId });
      // Sent again, approving answers with that same order and makes no other.
      expect(await svc.approveOffer(s.tech, a.offerId)).toMatchObject({ orderId });
      expect(await orderCount(s)).toBe(1);
      const quote = await svc.getQuote(s.office, (await offerRow(a.offerId)).quoteId);
      expect(quote.events.map((e) => e.action)).toEqual(
        expect.arrayContaining(["offer_approved", "approval_reopened", "approval_restored"]),
      );
    });

    it("keeps the order cancelled when its offer was cancelled meanwhile", async () => {
      const s = await setup();
      const { a, orderId } = await cancelledOrder(s);
      await svc.cancelOffer(s.office, a.offerId);
      await expect(
        purchasingService.setPurchaseStatus(s.admin, orderId, { status: "pending" }),
      ).rejects.toMatchObject({ code: "offer_unavailable", status: 409 });
      expect((await purchasingService.getPurchase(s.admin, orderId)).status).toBe("cancelled");
      expect(await offerRow(a.offerId)).toMatchObject({ status: "cancelled", orderId: null });
    });

    it("keeps the order cancelled when another offer took its line meanwhile", async () => {
      const s = await setup();
      const { a, b, orderId } = await cancelledOrder(s);
      await svc.approveOffer(s.tech, b.offerId);
      await expect(
        purchasingService.setPurchaseStatus(s.admin, orderId, { status: "pending" }),
      ).rejects.toMatchObject({ code: "offer_unavailable", status: 409 });
      expect((await purchasingService.getPurchase(s.admin, orderId)).status).toBe("cancelled");
      expect(await offerRow(a.offerId)).toMatchObject({ status: "received", orderId: null });
      expect(await orderCount(s)).toBe(2);
    });

    it("leaves an order made by hand alone", async () => {
      const s = await setup();
      const { orderId } = await purchasingService.createPurchase(s.admin, s.project.id, {
        kind: "subcontract",
        subcontractorId: s.supplierA,
        description: "A mano",
        status: "pending",
        lines: [{ lineageId: s.lineage("01"), amountCents: 10_000 }],
      });
      await purchasingService.setPurchaseStatus(s.admin, orderId, { status: "cancelled" });
      await purchasingService.setPurchaseStatus(s.admin, orderId, { status: "pending" });
      expect((await purchasingService.getPurchase(s.admin, orderId)).status).toBe("pending");
    });
  });

  it("shows in Administración's inbox, the pending orders first", async () => {
    const s = await setup();
    const { a } = await offered(s);
    await svc.approveOffer(s.tech, a.offerId);
    const inbox = await svc.listApprovedOffers(s.office);
    expect(inbox.offers.map((o) => o.code)).toEqual(["EST-PRV001-001"]);
    const other = await setup();
    expect((await svc.listApprovedOffers(other.office)).offers).toEqual([]);
  });
});
