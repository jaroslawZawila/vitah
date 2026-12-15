import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db, eq, projects } from "@repo/db";
import {
  budgetService,
  purchaseInvoicesService,
  purchaseSuppliersService as svc,
  purchasingService,
  subcontractorsService,
  subcontractorWorkersService,
  type Ctx,
} from "../src";
import { files } from "../src/testing";
import { framerDraft } from "./budget-fixture";

vi.mock("../src/storage", () => import("../src/testing"));

const company = (overrides: Record<string, unknown> = {}) => ({
  kind: "company",
  legalName: "Montajes Steel Norte S.L.",
  taxId: "B39123450",
  address: "Polígono Raos 4",
  postalCode: "39600",
  city: "Maliaño",
  ...overrides,
});

/**
 * A project with an accepted budget of chapters 01–03 (one line of 1.000 € at
 * cost each); a subcontract of line 03 (980 €, 5 % retention) and an order of
 * material for lines 01 and 02 (950 € + 500 €), both placed.
 */
async function setup(role: Ctx["role"] = "manager") {
  const tenant = await createTestTenant();
  const admin: Ctx = { tenantId: tenant.id, userId: (await createTestUser(tenant.id, { role: "admin" })).id, role: "admin" };
  const user = await createTestUser(tenant.id, { role, name: "Laura Pérez" });
  const ctx: Ctx = { tenantId: tenant.id, userId: user.id, role };
  const project = await createTestProject(tenant.id, {
    startDate: new Date("2026-06-01T00:00:00Z"),
    completionDate: new Date("2027-03-31T00:00:00Z"),
  });
  const { revisionId } = await framerDraft(admin, project.id, ["01", "02", "03"]);
  await budgetService.acceptRevision(admin, project.id, revisionId, {}, { unissued: true });
  const { id: subcontractorId } = await subcontractorsService.createSubcontractor(admin, company());
  const { id: supplierId } = await subcontractorsService.createSubcontractor(
    admin,
    company({ legalName: "Piedra de Liébana S.L.", taxId: "B39654322", suppliesOnly: true }),
  );
  const form = await purchasingService.getPurchaseForm(admin, project.id);
  const lineage = (code: string) => form.chapters.find((c) => c.code === code)!.lines[0]!.lineageId;
  const sub = await purchasingService.createPurchase(admin, project.id, {
    kind: "subcontract",
    subcontractorId,
    description: "Estructura Steel Frame",
    status: "contracted",
    orderedOn: "2026-06-18",
    retentionBp: 500,
    lines: [{ lineageId: lineage("03"), amountCents: 98_000 }],
  });
  const material = await purchasingService.createPurchase(admin, project.id, {
    kind: "material",
    subcontractorId: supplierId,
    description: "Hormigón y lámina",
    status: "ordered",
    orderedOn: "2026-06-01",
    lines: [
      { lineageId: lineage("01"), amountCents: 95_000 },
      { lineageId: lineage("02"), amountCents: 50_000 },
    ],
  });
  return { tenant, admin, ctx, project, subcontractorId, supplierId, lineage, subId: sub.orderId, materialId: material.orderId };
}

const invoice = (overrides: Record<string, unknown> = {}) => ({
  number: "MSN-2026/112",
  issuedOn: "2026-09-22",
  baseCents: 49_000,
  ...overrides,
});

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-19T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

/**
 * The subcontractor invoiced half its 980 € (5 % retention, due in three
 * days); the material supplier invoiced all its 1.450 € (21 % VAT) in August,
 * paid 500 € and owes the rest past due; a third company has no orders.
 */
async function withInvoices(s: Awaited<ReturnType<typeof setup>>) {
  await purchaseInvoicesService.createInvoice(s.admin, s.subId, invoice());
  const { invoiceId } = await purchaseInvoicesService.createInvoice(s.admin, s.materialId, {
    number: "PL-0815",
    issuedOn: "2026-08-01",
    baseCents: 145_000,
  });
  await purchaseInvoicesService.createPayment(s.admin, invoiceId, { amountCents: 50_000, paidOn: "2026-09-01" });
  await purchasingService.createPurchase(s.admin, s.project.id, {
    kind: "material",
    subcontractorId: s.supplierId,
    description: "Sin enviar",
    lines: [{ lineageId: s.lineage("02"), amountCents: 10_000, closesLine: false }],
  });
  await subcontractorsService.createSubcontractor(s.admin, company({ legalName: "Aislamientos Cantábrico S.L.", taxId: "B39811831", suppliesOnly: true }));
}

describe("Compras › Proveedores", () => {
  it("lists every company with what it was ordered, invoiced, paid and is owed; those owed most first", async () => {
    const s = await setup();
    await withInvoices(s);
    const { suppliers, summary } = await svc.listSuppliers(s.ctx);
    expect(suppliers.map((x) => x.legalName)).toEqual(["Piedra de Liébana S.L.", "Montajes Steel Norte S.L.", "Aislamientos Cantábrico S.L."]);
    expect(suppliers[0]).toEqual({
      id: s.supplierId,
      legalName: "Piedra de Liébana S.L.",
      supplierCode: "PRV002",
      // A manager sees the CIF in full (to search it); the lists show it masked.
      taxId: "B39654322",
      kind: "company",
      suppliesOnly: true,
      caeStatus: "apta",
      // A material supplier has no CAE documentation.
      docs: null,
      orders: 2,
      projects: 1,
      contractedCents: 145_000,
      invoicedCents: 145_000,
      // Without VAT, as invoiced: the 500 € paid cover 413,22 € of base (21 % VAT).
      paidCents: 41_322,
      outstandingCents: 125_450,
      overdueCents: 125_450,
      retainedCents: 0,
      // The pending order's: the day it was created (the database's clock).
      lastOrderOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(suppliers[1]).toMatchObject({
      suppliesOnly: false,
      orders: 1,
      contractedCents: 98_000,
      invoicedCents: 49_000,
      paidCents: 0,
      outstandingCents: 46_550,
      overdueCents: 0,
      retainedCents: 2_450,
      lastOrderOn: "2026-06-18",
      // Its seven mandatory documents, none uploaded yet.
      docs: { available: 0, pending: 7, expired: 0 },
    });
    expect(suppliers[2]).toMatchObject({ orders: 0, contractedCents: 0, outstandingCents: 0, lastOrderOn: null });
    expect(summary).toEqual({
      active: 2,
      contractedCents: 243_000,
      outstandingCents: 172_000,
      overdueCents: 125_450,
      overdueSuppliers: 1,
      retainedCents: 2_450,
    });
    expect((await purchaseInvoicesService.getPurchasingCounts(s.ctx)).suppliers).toBe(3);
    expect((await svc.listSuppliers(s.ctx)).canManage).toBe(true);
  });

  it("masks the CIF for viewers, who manage nothing", async () => {
    const s = await setup("viewer");
    const list = await svc.listSuppliers(s.ctx);
    expect(list.canManage).toBe(false);
    expect(list.suppliers.find((x) => x.id === s.subcontractorId)).toMatchObject({ taxId: "B39•••450" });
    const view = await svc.getSupplierPurchasing(s.ctx, s.subcontractorId);
    // Its closed line, contracted to it alone: 980 € against 1.000 € of cost.
    expect(view).toMatchObject({
      canManage: false,
      supplier: { taxId: "B39•••450" },
      deviation: { closedLines: 1, deviationCents: -2_000, deviationBp: -200 },
    });
  });

  it("shows one supplier's orders, invoices (owed first) and payments", async () => {
    const s = await setup("viewer");
    await withInvoices(s);
    const view = await svc.getSupplierPurchasing(s.ctx, s.supplierId);
    expect(view.supplier).toMatchObject({ legalName: "Piedra de Liébana S.L.", outstandingCents: 125_450 });
    expect(view.orders.map((o) => [o.description, o.status])).toEqual([
      ["Sin enviar", "pending"],
      ["Hormigón y lámina", "ordered"],
    ]);
    expect(view.invoices.map((i) => [i.number, i.state])).toEqual([["PL-0815", "overdue"]]);
    expect(view.payments.map((p) => [p.invoiceNumber, p.amountCents])).toEqual([["PL-0815", 50_000]]);
    expect(view.today).toBe("2026-10-19");
  });

  it("counts neither a deleted invoice or payment, nor a deleted obra's orders", async () => {
    const s = await setup();
    const before = await svc.listSuppliers(s.ctx);
    const { invoiceId } = await purchaseInvoicesService.createInvoice(s.admin, s.materialId, { number: "PL-0815", issuedOn: "2026-08-01", baseCents: 145_000 });
    const owed = await svc.listSuppliers(s.ctx);
    expect(owed.suppliers[0]).toMatchObject({ id: s.supplierId, invoicedCents: 145_000, paidCents: 0, outstandingCents: 175_450, overdueCents: 175_450 });
    const { paymentId } = await purchaseInvoicesService.createPayment(s.admin, invoiceId, { amountCents: 50_000, paidOn: "2026-09-01" });
    expect((await svc.listSuppliers(s.ctx)).suppliers[0]).toMatchObject({ paidCents: 41_322, outstandingCents: 125_450 });

    // The payment deleted: all of it is owed again. The invoice deleted: as before it existed.
    await purchaseInvoicesService.deletePayment(s.admin, paymentId);
    expect(await svc.listSuppliers(s.ctx)).toEqual(owed);
    expect((await svc.getSupplierPurchasing(s.ctx, s.supplierId)).payments).toEqual([]);
    await purchaseInvoicesService.deleteInvoice(s.admin, invoiceId);
    expect(await svc.listSuppliers(s.ctx)).toEqual(before);
    expect(await svc.getSupplierPurchasing(s.ctx, s.supplierId)).toMatchObject({ supplier: { invoicedCents: 0, outstandingCents: 0 }, invoices: [], payments: [] });

    // The obra deleted: its orders are nobody's any more.
    await withInvoices(s);
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, s.project.id));
    const { suppliers, summary } = await svc.listSuppliers(s.ctx);
    expect(suppliers).toHaveLength(3);
    for (const supplier of suppliers) {
      expect(supplier).toMatchObject({ orders: 0, projects: 0, contractedCents: 0, invoicedCents: 0, paidCents: 0, outstandingCents: 0, overdueCents: 0, retainedCents: 0, lastOrderOn: null });
    }
    expect(summary).toEqual({ active: 0, contractedCents: 0, outstandingCents: 0, overdueCents: 0, overdueSuppliers: 0, retainedCents: 0 });
    expect(await svc.getSupplierPurchasing(s.ctx, s.supplierId)).toMatchObject({ orders: [], contracts: [], invoices: [], payments: [] });
  });

  it("shows its data and its placed orders by obra and budget line, with each order's milestones, invoices and proofs", async () => {
    const s = await setup();
    // Another supplier also contracts a little of line 03: the line's deviation counts both, the progress only its own.
    await purchasingService.createPurchase(s.admin, s.project.id, {
      kind: "material",
      subcontractorId: s.supplierId,
      description: "Tornillería",
      status: "ordered",
      orderedOn: "2026-06-20",
      lines: [{ lineageId: s.lineage("03"), amountCents: 2_000, closesLine: false }],
    });
    // A pending order is no contract yet.
    await purchasingService.createPurchase(s.admin, s.project.id, {
      kind: "subcontract",
      subcontractorId: s.subcontractorId,
      description: "Remates",
      lines: [{ lineageId: s.lineage("01"), amountCents: 3_000, closesLine: false }],
    });
    await purchaseInvoicesService.setOrderMilestones(s.admin, s.subId, {
      milestones: [
        { concept: "Estructura fabricada", amountCents: 49_000 },
        { concept: "Fin de montaje", amountCents: 49_000 },
      ],
    });
    const form = await purchaseInvoicesService.getInvoiceForm(s.admin, { orderId: s.subId });
    const first = form.order!.milestones[0]!;
    const { invoiceId } = await purchaseInvoicesService.createInvoice(s.admin, s.subId, invoice({ milestoneId: first.id }));
    await purchaseInvoicesService.createPayment(s.admin, invoiceId, {
      amountCents: 46_550,
      paidOn: "2026-10-01",
      file: new File(["%PDF-1.7 justificante"], "justificante.pdf", { type: "application/pdf" }),
    });

    const view = await svc.getSupplierPurchasing(s.ctx, s.subcontractorId);
    expect(view.supplier).toMatchObject({ legalName: "Montajes Steel Norte S.L.", taxId: "B39123450" });
    expect(view.profile).toMatchObject({
      address: "Polígono Raos 4",
      postalCode: "39600",
      city: "Maliaño",
      terms: { retentionBp: [500] },
    });
    expect(view.contracts).toHaveLength(1);
    const obra = view.contracts[0]!;
    expect(obra).toMatchObject({ projectId: s.project.id, projectRef: s.project.ref });
    expect(obra.lines).toHaveLength(1);
    const line = obra.lines[0]!;
    expect(line).toMatchObject({
      chapterCode: "03",
      costCents: 100_000,
      contractedCents: 98_000,
      othersCents: 2_000,
      contracting: "closed",
      // 980 € + 20 € against 1.000 €.
      deviationCents: 0,
      progress: "invoiced",
      invoicedCents: 49_000,
      overdue: false,
    });
    // The line is shared with another supplier: its deviation is not this one's to answer for.
    expect(view.deviation).toEqual({ closedLines: 0, deviationCents: null, deviationBp: null });
    expect(line.orders).toHaveLength(1);
    const order = line.orders[0]!;
    expect(order).toMatchObject({ id: s.subId, kind: "subcontract", status: "contracted" });
    expect(order.milestones.map((m) => [m.concept, m.amountCents, m.progress])).toEqual([
      ["Estructura fabricada", 49_000, "paid"],
      ["Fin de montaje", 49_000, "contracted"],
    ]);
    expect(order.invoices).toEqual([
      expect.objectContaining({ id: invoiceId, number: "MSN-2026/112", baseCents: 49_000, state: "paid" }),
    ]);
    expect(order.payments).toEqual([expect.objectContaining({ invoiceId, paidOn: "2026-10-01", amountCents: 46_550, hasProof: true })]);
  });

  it("shows its documents (its own and each obra's) and its workers by availability", async () => {
    const s = await setup();
    const pdf = () => new File(["%PDF-1.7 certificado"], "certificado.pdf", { type: "application/pdf" });
    await subcontractorsService.uploadDocument(s.admin, s.subcontractorId, { requirementId: "cert_aeat_contratistas", issuedAt: "2026-10-01", file: pdf() });
    // Valid for a month: expired on 1 September.
    await subcontractorsService.uploadDocument(s.admin, s.subcontractorId, { requirementId: "cert_tgss", issuedAt: "2026-08-01", file: pdf() });
    await subcontractorsService.assignToProject(s.admin, s.subcontractorId, s.project.id, { chapterCodes: ["03"] });
    const { id: workerId } = await subcontractorWorkersService.createWorker(s.admin, {
      subcontractorId: s.subcontractorId,
      firstName: "Iván",
      surnames: "Gómez Ruiz",
      idDocument: "72145836b",
    });
    // Uploaded, not validated yet: it counts as filed.
    await subcontractorsService.uploadDocument(s.admin, s.subcontractorId, { requirementId: "alta_ss", issuedAt: "2026-10-01", file: pdf(), workerId });

    const { documentation, supplier } = await svc.getSupplierPurchasing(s.ctx, s.subcontractorId);
    expect(documentation!.obras).toEqual([{ projectId: s.project.id, projectRef: s.project.ref, projectAddress: s.project.address }]);
    const byRequirement = new Map(documentation!.documents.map((d) => [`${d.requirementId}|${d.projectRef ?? ""}`, d]));
    expect(byRequirement.get("cert_aeat_contratistas|")).toMatchObject({ availability: "available", state: "uploaded", versions: 1, versionId: expect.any(String) });
    expect(byRequirement.get("cert_tgss|")).toMatchObject({ availability: "expired", state: "expired", expiresAt: "2026-09-01" });
    expect(byRequirement.get("evaluacion_riesgos|")).toMatchObject({ availability: "pending", state: "missing", documentId: null, versionId: null, versions: 0 });
    expect(byRequirement.get(`adhesion_pss|${s.project.ref}`)).toMatchObject({ availability: "pending", projectId: s.project.id });
    // Optional documents never asked for aren't listed.
    expect(byRequirement.has("escrituras_036|")).toBe(false);
    expect(documentation!.documents).toHaveLength(8);
    // A worker goes by their own documents (the company's expired certificate is its own row): their Social Security
    // registration is filed, the rest missing.
    expect(documentation!.workers).toEqual([
      expect.objectContaining({ id: workerId, name: "Iván Gómez Ruiz", idDocumentMasked: "72•••836B", availability: "pending", docsAvailable: 1 }),
    ]);
    const { reasons } = documentation!.workers[0]!;
    expect(reasons).toContainEqual({ code: "missing", requirementId: "aptitud_medica" });
    expect(reasons).not.toContainEqual({ code: "company_blocked" });
    expect(reasons).not.toContainEqual(expect.objectContaining({ requirementId: "alta_ss" }));
    // The documents only, the same on its page and in the list (which loads no worker).
    expect(supplier.docs).toEqual({ available: 1, pending: 6, expired: 1 });
    expect((await svc.listSuppliers(s.ctx)).suppliers.find((x) => x.id === s.subcontractorId)!.docs).toEqual(supplier.docs);
    expect((await svc.getSupplierPurchasing(s.ctx, s.supplierId)).documentation).toBeNull();
  });

  it("stays within its tenant", async () => {
    const s = await setup();
    await withInvoices(s);
    const other = await setup();
    await expect(svc.getSupplierPurchasing(other.ctx, s.supplierId)).rejects.toMatchObject({ code: "not_found" });
    const theirs = await svc.listSuppliers(other.ctx);
    expect(theirs.suppliers.map((x) => x.id).sort()).toEqual([other.subcontractorId, other.supplierId].sort());
    // Each tenant's supplier codes are its own.
    expect(theirs.suppliers.map((x) => x.supplierCode).sort()).toEqual(["PRV001", "PRV002"]);
    expect(theirs.summary.outstandingCents).toBe(0);
  });
});
