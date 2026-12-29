import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, eq, projects } from "@repo/db";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { budgetService, constructionService, contractsService, hitosService, salesService, type Ctx } from "../src";
import { contractDocx } from "../src/contracts";
import { files } from "../src/testing";
import { framerDraft } from "./budget-fixture";

vi.mock("../src/storage", () => import("../src/testing"));

const pdf = (text = "%PDF-1.7 factura") => new File([text], "doc.pdf", { type: "application/pdf" });
const docx = () => new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])], "contrato.docx");

/** An obra with an accepted budget of 01–03, its hitos (H1 closed by chapter 01), and the roles. */
async function setup({ accept = true } = {}) {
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
  const client = await createTestUser(tenant.id, {
    role: "client",
    name: "Javier Ortega",
  });
  const project = await createTestProject(tenant.id, {
    clientUserId: client.id,
  });
  const { revisionId } = await framerDraft(admin, project.id, ["01", "02", "03"]);
  if (accept) await budgetService.acceptRevision(admin, project.id, revisionId, {}, { unissued: true });
  const hitos = await hitosService.listHitos(admin, project.id);
  const h1 = hitos.find((h) => h.code === "H1")!;
  if (accept)
    await hitosService.updateHito(admin, project.id, h1.id, {
      chapterCodes: ["01"],
    });
  return { tenant, admin, office, tech, viewer, project, h1, revisionId };
}

/** The técnico finishes chapter 01 (H1 reached) and marks H1 «Hito alcanzado y facturar». */
async function meetH1(s: Awaited<ReturnType<typeof setup>>) {
  await constructionService.startChapter(s.tech, s.project.id, "01", {
    date: "2026-11-02",
  });
  await constructionService.finishChapter(s.tech, s.project.id, "01", {
    date: "2026-11-10",
  });
  await hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "requested" });
}

beforeEach(async () => {
  await resetDatabase();
  files.clear?.();
});

describe("hitos to invoice (Ventas › Facturas y cobros)", () => {
  it("lists a hito once the técnico marks it, until its invoice is registered", async () => {
    const s = await setup();
    expect((await salesService.listInvoiceableHitos(s.office)).hitos).toEqual([]);
    await meetH1(s);
    const { hitos, withdrawn } = await salesService.listInvoiceableHitos(s.viewer);
    expect(withdrawn).toEqual([]);
    expect(hitos).toHaveLength(1);
    expect(hitos[0]).toMatchObject({
      hitoId: s.h1.id,
      code: "H1",
      projectRef: s.project.ref,
      clientName: "Javier Ortega",
      source: "manual",
    });
    expect(hitos[0]!.amountCents).toBeGreaterThan(0);
    expect(await salesService.salesCounts(s.office)).toEqual({ toInvoice: 1, withdrawn: 0 });
    // Marked twice: still one.
    expect(await hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "requested" })).toMatchObject({ changed: false });
    expect((await salesService.listInvoiceableHitos(s.office)).hitos).toHaveLength(1);

    await hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "invoice", {
      file: pdf(),
      date: "2026-11-12",
      number: "FV-26-001",
    });
    expect((await salesService.listInvoiceableHitos(s.office)).hitos).toEqual([]);
    expect(await salesService.salesCounts(s.office)).toEqual({ toInvoice: 0, withdrawn: 0 });
    const h1 = (await hitosService.listHitos(s.office, s.project.id)).find((h) => h.code === "H1")!;
    expect(h1).toMatchObject({
      invoicedOn: "2026-11-12",
      invoiceNumber: "FV-26-001",
      salesState: "invoiced",
    });
    // Invoiced: it can't go back to «Pendiente».
    await expect(hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "pending" })).rejects.toMatchObject({
      code: "already_invoiced",
      status: 409,
    });
  });

  it("can be marked by the técnico whatever its chapters, never by Administración or a viewer", async () => {
    const s = await setup();
    // H1 with chapter 01 not even started: the técnico decides.
    await hitosService.setSalesState(s.admin, s.project.id, s.h1.id, { state: "requested" });
    expect((await salesService.listInvoiceableHitos(s.office)).hitos.map((h) => h.code)).toEqual(["H1"]);
    for (const ctx of [s.office, s.viewer]) {
      await expect(hitosService.setSalesState(ctx, s.project.id, s.h1.id, { state: "pending" })).rejects.toMatchObject({ status: 403 });
    }
    await expect(hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "invoiced" })).rejects.toMatchObject({
      code: "invalid_input",
      status: 400,
    });
  });

  it("goes back to «Pendiente»: off the list, the correction shown until Administración marks it seen, all kept", async () => {
    const s = await setup();
    await meetH1(s);
    expect(await hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "pending" })).toMatchObject({ changed: true });
    // Again: nothing to take off.
    expect(await hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "pending" })).toMatchObject({ changed: false });

    const { hitos, withdrawn } = await salesService.listInvoiceableHitos(s.office);
    expect(hitos).toEqual([]);
    expect(withdrawn).toMatchObject([{ hitoId: s.h1.id, code: "H1", withdrawnAt: expect.any(String) }]);
    expect(await salesService.salesCounts(s.office)).toEqual({ toInvoice: 0, withdrawn: 1 });
    const h1 = (await hitosService.listHitos(s.office, s.project.id)).find((h) => h.code === "H1")!;
    expect(h1).toMatchObject({ salesState: "pending", invoiceRequestedAt: null });

    // A viewer can't mark it seen; Administración can.
    await expect(salesService.markWithdrawalSeen(s.viewer, withdrawn[0]!.requestId)).rejects.toMatchObject({ status: 403 });
    await salesService.markWithdrawalSeen(s.office, withdrawn[0]!.requestId);
    expect((await salesService.listInvoiceableHitos(s.office)).withdrawn).toEqual([]);
    // A live request is not a correction to mark seen.
    await hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "requested" });
    const [live] = (await salesService.listInvoiceableHitos(s.office)).hitos;
    await expect(salesService.markWithdrawalSeen(s.office, live!.requestId)).rejects.toMatchObject({ status: 404 });
    expect(live!.requestId).not.toBe(withdrawn[0]!.requestId);

    // The hito's history keeps each step.
    const { events } = await hitosService.getHito(s.admin, s.project.id, s.h1.id);
    expect(events.map((e) => [e.action, e.detail])).toEqual([
      ["invoice_requested", { source: "manual" }],
      ["invoice_request_withdrawn", { source: "manual" }],
      ["invoice_requested", { source: "manual" }],
    ]);
  });

  it("is the tenant's own", async () => {
    const s = await setup();
    await meetH1(s);
    await hitosService.setSalesState(s.tech, s.project.id, s.h1.id, { state: "pending" });
    const other = await setup();
    expect(await salesService.listInvoiceableHitos(other.office)).toEqual({ hitos: [], withdrawn: [] });
    expect(await salesService.salesCounts(other.office)).toEqual({ toInvoice: 0, withdrawn: 0 });
    const [withdrawn] = (await salesService.listInvoiceableHitos(s.office)).withdrawn;
    await expect(salesService.markWithdrawalSeen(other.office, withdrawn!.requestId)).rejects.toMatchObject({ status: 404 });
    await expect(hitosService.setSalesState(other.tech, s.project.id, s.h1.id, { state: "requested" })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("a contract signed (Ventas › Contratos)", () => {
  async function sign(s: Awaited<ReturnType<typeof setup>>) {
    const { contractId } = await contractsService.generateContract(s.office, s.project.id);
    await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf() });
    await contractsService.confirmSigned(s.office, contractId, { companySigned: true, clientSigned: true });
    return contractId;
  }

  it("puts the hitos invoiced at signing (H0) on the list to invoice, once", async () => {
    const s = await setup();
    const h0 = (await hitosService.listHitos(s.admin, s.project.id)).find((h) => h.code === "H0")!;
    expect(h0.invoiceOnSigning).toBe(true);
    const rev = async () => (await db.select({ rev: projects.obraRev }).from(projects).where(eq(projects.id, s.project.id)))[0]!.rev;
    const before = await rev();
    const contractId = await sign(s);
    // The client's open app reloads: H0 is reached now.
    expect(await rev()).toBeGreaterThan(before);
    const { hitos } = await salesService.listInvoiceableHitos(s.office);
    expect(hitos).toMatchObject([{ hitoId: h0.id, code: "H0", source: "signing", clientName: "Javier Ortega" }]);
    // Confirmed again (a resend): nothing more.
    await contractsService.confirmSigned(s.office, contractId, { companySigned: true, clientSigned: true });
    expect((await salesService.listInvoiceableHitos(s.office)).hitos).toHaveLength(1);
  });

  it("leaves out a hito already invoiced, or not invoiced at signing", async () => {
    const s = await setup();
    const hitos = await hitosService.listHitos(s.admin, s.project.id);
    const h0 = hitos.find((h) => h.code === "H0")!;
    await hitosService.updateHito(s.admin, s.project.id, h0.id, { invoiceOnSigning: false });
    // H1 billed at signing instead, and already invoiced.
    await hitosService.updateHito(s.admin, s.project.id, s.h1.id, { invoiceOnSigning: true });
    await hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "invoice", { file: pdf(), number: "FV-26-010" });
    await sign(s);
    expect((await salesService.listInvoiceableHitos(s.office)).hitos).toEqual([]);
  });
});

describe("a hito's invoice and payment", () => {
  it("are Administración's too, while the acta stays the técnico's", async () => {
    const s = await setup();
    await hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "invoice", { file: pdf(), number: "FV-26-002" });
    await hitosService.registerPayment(s.office, s.project.id, s.h1.id, {
      paidOn: "2026-11-20",
      amountCents: 1_000,
    });
    await expect(
      hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "acta", {
        file: pdf(),
        date: "2026-11-01",
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      hitosService.uploadHitoFile(s.viewer, s.project.id, s.h1.id, "invoice", {
        file: pdf(),
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("keep an invoice number once in the company; a corrected PDF keeps the number it had", async () => {
    const s = await setup();
    const h2 = (await hitosService.listHitos(s.admin, s.project.id)).find((h) => h.code === "H2")!;
    await hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "invoice", { file: pdf(), number: "FV-26-003" });
    await expect(
      hitosService.uploadHitoFile(s.office, s.project.id, h2.id, "invoice", {
        file: pdf(),
        number: "FV-26-003",
      }),
    ).rejects.toMatchObject({
      code: "duplicate_number",
      status: 409,
    });
    await hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "invoice", { file: pdf("%PDF-corregida") });
    const h1 = (await hitosService.listHitos(s.office, s.project.id)).find((h) => h.code === "H1")!;
    expect(h1.invoiceNumber).toBe("FV-26-003");
    // Another tenant may use the same number.
    const other = await setup();
    await hitosService.uploadHitoFile(other.office, other.project.id, other.h1.id, "invoice", {
      file: pdf(),
      number: "FV-26-003",
    });
  });
});

describe("a hito's invoice taken off", () => {
  it("frees its number, which the history keeps", async () => {
    const s = await setup();
    const h2 = (await hitosService.listHitos(s.admin, s.project.id)).find((h) => h.code === "H2")!;
    await hitosService.uploadHitoFile(s.office, s.project.id, s.h1.id, "invoice", { file: pdf(), number: "FV-26-009" });
    await hitosService.removeHitoFile(s.office, s.project.id, s.h1.id, "invoice");
    expect(
      (await hitosService.listHitos(s.office, s.project.id)).find((h) => h.code === "H1")!.invoiceNumber,
    ).toBeNull();
    await hitosService.uploadHitoFile(s.office, s.project.id, h2.id, "invoice", { file: pdf(), number: "FV-26-009" });
    const events = (await hitosService.getHito(s.admin, s.project.id, s.h1.id)).events;
    expect(events.find((e) => e.action === "invoice_removed")?.detail).toMatchObject({ number: "FV-26-009" });
  });
});

describe("contracts (Ventas › Contratos)", () => {
  it("can't be generated without an accepted revision", async () => {
    const s = await setup({ accept: false });
    await expect(contractsService.generateContract(s.office, s.project.id)).rejects.toMatchObject({
      code: "not_accepted",
    });
    expect((await contractsService.listContracts(s.office)).items).toEqual([]);
  });

  it("are generated by Administración from the accepted revision, once, with a first Word", async () => {
    const s = await setup();
    expect((await contractsService.listContracts(s.office)).items).toMatchObject([
      {
        projectId: s.project.id,
        contract: null,
        accepted: { revisionId: s.revisionId },
      },
    ]);
    const { contractId } = await contractsService.generateContract(s.office, s.project.id);
    expect(await contractsService.generateContract(s.office, s.project.id)).toEqual({ contractId });
    const contract = await contractsService.getContract(s.viewer, contractId);
    expect(contract).toMatchObject({
      status: "pending_signature",
      clientName: "Javier Ortega",
      projectRef: s.project.ref,
    });
    expect(contract.files).toMatchObject([{ kind: "word", version: 1 }]);
    expect(contract.hitos.length).toBeGreaterThan(0);
    // The list prices every obra in one read: the same price the contract was generated with.
    const listed = (await contractsService.listContracts(s.office)).items.find((i) => i.projectId === s.project.id)!;
    expect(listed.accepted!.amountCents).toBe(contract.amountCents);
    const word = await contractsService.openContractFile(s.office, contractId, contract.files[0]!.id);
    const head = new Uint8Array(await new Response(word.body).arrayBuffer()).slice(0, 4);
    expect([...head]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("are not a viewer's to generate", async () => {
    const s = await setup();
    await expect(contractsService.generateContract(s.viewer, s.project.id)).rejects.toMatchObject({ status: 403 });
  });

  it("are a manager's to generate, keep and confirm too, as an admin's (CV-01)", async () => {
    const s = await setup();
    const { contractId } = await contractsService.generateContract(s.tech, s.project.id);
    await contractsService.addContractFile(s.tech, contractId, {
      kind: "signed",
      file: pdf(),
    });
    await contractsService.confirmSigned(s.tech, contractId, { companySigned: true, clientSigned: true });
    expect((await contractsService.getContract(s.tech, contractId)).status).toBe("signed");
  });

  it("keep every version and become «Firmado» only once both signatures are confirmed on the signed copy", async () => {
    const s = await setup();
    const { contractId } = await contractsService.generateContract(s.office, s.project.id);
    expect(
      await contractsService.addContractFile(s.office, contractId, {
        kind: "word",
        file: docx(),
        note: "Plazos",
      }),
    ).toEqual({ version: 2 });
    await expect(
      contractsService.addContractFile(s.office, contractId, {
        kind: "word",
        file: pdf(),
      }),
    ).rejects.toMatchObject({ code: "invalid_file_type" });
    await expect(
      contractsService.confirmSigned(s.office, contractId, {
        companySigned: true,
        clientSigned: true,
      }),
    ).rejects.toMatchObject({ code: "missing_file" });
    await contractsService.addContractFile(s.office, contractId, {
      kind: "signed",
      file: pdf(),
    });
    await expect(
      contractsService.confirmSigned(s.office, contractId, {
        companySigned: true,
      }),
    ).rejects.toMatchObject({ code: "missing_fields" });
    await contractsService.confirmSigned(s.office, contractId, {
      companySigned: true,
      clientSigned: true,
    });
    expect(await contractsService.getContract(s.office, contractId)).toMatchObject({
      status: "signed",
      signedCheckedAt: expect.any(String),
    });
    // A new signed copy waits for its signatures again; nothing is replaced.
    await contractsService.addContractFile(s.office, contractId, {
      kind: "signed",
      file: pdf("%PDF-2"),
    });
    const after = await contractsService.getContract(s.office, contractId);
    expect(after.status).toBe("pending_signature");
    expect(after.files.filter((f) => f.kind === "signed").map((f) => f.version)).toEqual([2, 1]);
    expect(after.files.filter((f) => f.kind === "word")).toHaveLength(2);
  });

  it("mark the newest Word and signed copy as current; every annex is its own document (CV-03)", async () => {
    const s = await setup();
    const { contractId } = await contractsService.generateContract(s.office, s.project.id);
    await contractsService.addContractFile(s.office, contractId, { kind: "annex", file: pdf("%PDF-anexo 1") });
    await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-1") });
    await contractsService.addContractFile(s.office, contractId, { kind: "word", file: docx(), note: "Plazos" });
    await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-2") });
    await contractsService.addContractFile(s.office, contractId, { kind: "annex", file: pdf("%PDF-anexo 2") });
    const { files } = await contractsService.getContract(s.viewer, contractId);
    expect(files.map((f) => [f.kind, f.version, f.current])).toEqual([
      ["word", 2, true],
      ["word", 1, false],
      ["signed", 2, true],
      ["signed", 1, false],
      ["annex", 2, true],
      ["annex", 1, true],
    ]);
    // An earlier version is still there to download.
    const earlier = await contractsService.openContractFile(s.viewer, contractId, files[3]!.id);
    expect(await new Response(earlier.body).text()).toBe("%PDF-1");
  });

  it("keep one version when the same file is sent again (CV-04)", async () => {
    const s = await setup();
    const { contractId } = await contractsService.generateContract(s.office, s.project.id);
    const kinds = async () => (await contractsService.getContract(s.office, contractId)).files.map((f) => [f.kind, f.version]);
    expect(await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-1") })).toEqual({
      version: 1,
    });
    await contractsService.confirmSigned(s.office, contractId, { companySigned: true, clientSigned: true });
    // The same signed copy again: the same answer, nothing new, and it stays «Firmado».
    expect(await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-1") })).toEqual({
      version: 1,
    });
    expect((await contractsService.getContract(s.office, contractId)).status).toBe("signed");
    // Twice at once (a double click): one version.
    const both = await Promise.all([
      contractsService.addContractFile(s.office, contractId, { kind: "annex", file: pdf("%PDF-anexo") }),
      contractsService.addContractFile(s.office, contractId, { kind: "annex", file: pdf("%PDF-anexo") }),
    ]);
    expect(both).toEqual([{ version: 1 }, { version: 1 }]);
    // An older annex sent again is the same annex; a signed copy like an older one (not the newest) is a new version.
    await contractsService.addContractFile(s.office, contractId, { kind: "annex", file: pdf("%PDF-anexo 2") });
    expect(await contractsService.addContractFile(s.office, contractId, { kind: "annex", file: pdf("%PDF-anexo") })).toEqual({
      version: 1,
    });
    await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-2") });
    expect(await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-1") })).toEqual({
      version: 3,
    });
    // The same file again with a note of its own is a deliberate new version: the note is never lost.
    expect(
      await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-1"), note: "Con firma del cónyuge" }),
    ).toEqual({ version: 4 });
    expect(
      await contractsService.addContractFile(s.office, contractId, { kind: "signed", file: pdf("%PDF-1"), note: "Con firma del cónyuge" }),
    ).toEqual({ version: 4 });
    expect(await kinds()).toEqual([
      ["word", 1],
      ["signed", 4],
      ["signed", 3],
      ["signed", 2],
      ["signed", 1],
      ["annex", 2],
      ["annex", 1],
    ]);
    // What was sent again left nothing behind in storage: one blob per version kept (and the generated Word).
    expect(files.size).toBe(7);
  });

  it("are the tenant's own", async () => {
    const s = await setup();
    const { contractId } = await contractsService.generateContract(s.office, s.project.id);
    const other = await setup();
    await expect(contractsService.getContract(other.office, contractId)).rejects.toMatchObject({ status: 404 });
    await expect(
      contractsService.addContractFile(other.office, contractId, {
        kind: "signed",
        file: pdf(),
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("write a Word document: a zip holding word/document.xml", () => {
    const bytes = contractDocx({
      company: "Vitah & Co",
      client: "Javier <Ortega>",
      projectRef: "VTH-26-004",
      address: "C/ del Pinar 12",
      revisionNumber: 2,
      acceptedOn: "2026-10-03",
      amountCents: 41_260_000,
      vatRateBp: 1000,
      hitos: [
        {
          code: "H1",
          name: "Cimentación",
          pctBp: 1500,
          amountCents: 6_189_000,
        },
      ],
    });
    const text = new TextDecoder().decode(bytes);
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(text).toContain("word/document.xml");
  });
});
