import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { strFromU8, unzipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  db,
  eq,
  obraHitos,
  projectDocuments,
  purchaseDocumentChecks,
  purchaseOrderDocuments,
  purchaseOrderDocumentVersions,
  purchaseOrders,
  projectExports,
  projects,
  subcontractorDocuments,
  subcontractorDocumentVersions,
  subcontractorWorkers,
  customers,
  customerFiles,
  supplierBankAccounts,
} from "@repo/db";
import * as tablesOf from "@repo/db/schema";
import { createTestDocument, createTestPhoto, createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import type { Ctx } from "../src/context";
import * as construction from "../src/construction";
import * as documents from "../src/documents";
import * as hitos from "../src/hitos";
import { FOLLOWS, loadProjectRecords, NOT_EXPORTED } from "../src/project-export-data";
import { planFiles, splitParts, type ExportFile } from "../src/project-export-files";
import * as svc from "../src/project-export";
import * as projectsService from "../src/projects";
import * as purchaseDocuments from "../src/purchase-documents";
import * as invoicesService from "../src/purchase-invoices";
import * as obra from "../src/obra";
import { seedControl, seedObra } from "../src/seed/seed-obra";
import { seedPlanning } from "../src/seed/planning";
import { seedPurchaseInvoices } from "../src/seed/purchase-invoices";
import { seedPurchasing } from "../src/seed/purchasing";
import { seedSubcontractors } from "../src/seed/subcontractors";
import { seedSupplierQuotes } from "../src/seed/supplier-quotes";
import { files } from "../src/testing";
import { todayInSpain } from "../src/obra-calc";
import { readSchema } from "./soft-delete-guard";

vi.mock("../src/storage", () => import("../src/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

async function setup(ref = "VTH-26-001") {
  const tenant = await createTestTenant();
  const admin = await createTestUser(tenant.id, { role: "admin", name: "Marta Admin" });
  const project = await createTestProject(tenant.id, { ref, startDate: new Date("2026-01-15"), completionDate: new Date("2027-01-15") });
  const ctx: Ctx = { tenantId: tenant.id, userId: admin.id, role: "admin" };
  return { tenant, project, ctx };
}

/** A document of the project with its file in the store. */
async function storedDocument(ctx: Ctx, projectId: string, overrides: Partial<typeof projectDocuments.$inferInsert> = {}) {
  const document = await createTestDocument(ctx.tenantId, projectId, overrides);
  files.set(document.pathname, new Blob([`%PDF ${document.title}`]));
  return document;
}

async function download(ctx: Ctx, projectId: string, input: Record<string, unknown> = {}) {
  const { body, ...meta } = await svc.exportProject(ctx, projectId, input);
  const zip = unzipSync(new Uint8Array(await new Response(body as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer()));
  const text = (path: string) => strFromU8(zip[path]!);
  return { ...meta, zip, text, paths: Object.keys(zip), data: () => JSON.parse(text("datos.json")) as { tablas: Record<string, Record<string, unknown>[]>; archivos: { ruta: string }[]; personas: { name: string }[] } };
}

describe("what a download covers", () => {
  const schemaDir = fileURLToPath(new URL("../../db/src/schema", import.meta.url));
  const schema = readSchema(readdirSync(schemaDir).map((f) => readFileSync(join(schemaDir, f), "utf8")).join("\n"));
  const exported = async () => {
    const { ctx, project } = await setup();
    return new Set(Object.keys(await db.transaction((tx) => loadProjectRecords(tx, ctx.tenantId, project.id))));
  };

  it("has every table under a project, its customer or its companies, or says why not", async () => {
    const tables = await exported();
    // What any table hangs from says nothing of a project's.
    const parents = [...tables].filter((t) => t !== "users");
    const related = [...schema.tables.values()].filter((t) => t.underProject || [...t.references.values()].some((to) => parents.includes(to))).map((t) => t.name);
    expect(related.filter((t) => !tables.has(t) && !(t in NOT_EXPORTED))).toEqual([]);
    expect(Object.keys(NOT_EXPORTED).filter((t) => tables.has(t) || !related.includes(t))).toEqual([]);
    // Nothing of a login, a bank account or another service.
    expect([...tables].filter((t) => /mfa|session|account|token|setting|remittance/i.test(t))).toEqual([]);
  });

  it("knows every column that names a stored file", async () => {
    // (A photo's thumbnail is found by the photo's own path.) A new one: place it in planFiles (src/project-export-files.ts), then add it here.
    const columns = [...(await exported())]
      .filter((t) => t !== "users")
      .flatMap((t) => Object.keys(tablesOf[t as keyof typeof tablesOf]).filter((c) => /pathname$/i.test(c)).map((c) => `${t}.${c}`));
    expect(columns.sort()).toEqual([
      "customerFiles.pathname",
      "obraHitoPayments.proofPathname",
      "obraHitos.actaPathname",
      "obraHitos.invoicePathname",
      "obraIssueFiles.pathname",
      "projectDocuments.pathname",
      "projectPhotos.pathname",
      "purchaseDocumentChecks.pathname", // The file it read, which is another row's.
      "purchaseInvoiceFiles.pathname",
      "purchaseOrderDocumentVersions.pathname",
      "purchaseOrders.filePathname",
      "purchasePayments.filePathname",
      "salesContractFiles.pathname",
      "subcontractorDocumentVersions.pathname",
      "supplierQuoteFiles.pathname",
      "warrantyClaimPhotos.pathname",
    ]);
  });

  it("knows what goes with each deleted row", async () => {
    const tables = await exported();
    // Pointers: the row stands without what it names. The rest belongs to it. (A company's papers go by its assignment.)
    const pointers = ["budgetRevisions.acceptedDocumentId", "budgetApprovals.documentId", "purchaseInvoices.rectifiesId", "purchaseOrderAmendments.documentId"];
    const owned = [...schema.tables.values()]
      .filter((t) => tables.has(t.name))
      .flatMap((t) => [...t.references].filter(([, to]) => to !== "projects" && schema.tables.get(to)?.soft).map(([column, to]) => [t.name, column, to]))
      .filter(([table, column]) => !pointers.includes(`${table}.${column}`));
    expect(owned.filter((o) => !FOLLOWS.some((f) => f.join() === o.join()))).toEqual([]);
  });
});

describe("downloading a project", () => {
  it("gives its files in folders, its records in Excel and JSON, and says what it holds", { timeout: 60_000 }, async () => {
    const { ctx, project } = await setup();
    await seedObra(ctx, project.id);
    await seedControl(ctx, project.id);
    await seedPlanning(ctx, project.id);
    await seedSubcontractors(ctx, project.id, { files: true });
    await seedPurchasing(ctx, project.id);
    await seedPurchaseInvoices(ctx, project.id);
    await seedSupplierQuotes(ctx, project.id);
    await storedDocument(ctx, project.id, { title: "Licencia de obras" });
    const [customer] = await db.insert(customers).values({ tenantId: ctx.tenantId, number: 1, firstName: "Ana", surnames: "Ruiz" }).returning();
    await db.update(projects).set({ customerId: customer!.id }).where(eq(projects.id, project.id));
    await db.insert(customerFiles).values({ tenantId: ctx.tenantId, customerId: customer!.id, filename: "DNI.pdf", pathname: "customers/dni.pdf", sizeBytes: 3, sha256: "x" });
    files.set("customers/dni.pdf", new Blob(["dni"]));

    const { filename, contentType, zip, paths, text, data } = await download(ctx, project.id);

    expect({ filename, contentType }).toEqual({ filename: `VTH-26-001_${todayInSpain()}.zip`, contentType: "application/zip" });
    expect(paths.slice(0, 2)).toEqual(["datos.xlsx", "datos.json"]);
    expect(paths.at(-1)).toBe("LEEME.txt");
    expect(text("01 Documentos/Licencia de obras.pdf")).toBe("%PDF Licencia de obras");
    expect(text("04 Ventas/Cliente/DNI.pdf")).toBe("dni");
    expect(paths.some((p) => /^04 Ventas\/H3 .+\/Factura .+\.pdf$/.test(p))).toBe(true);
    expect(paths.some((p) => /^07 Subcontratas\/Electricidad Saja S\.L\. \(B\d+\)\/Trabajadores\/.+\/alta_ss v1\.pdf$/.test(p))).toBe(true);
    // Every file the store holds of the obra, once, but the medical ones.
    const { size } = await svc.getExportInfo(ctx, project.id);
    expect(paths).toHaveLength(size.files + 3);
    expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(paths.length);
    expect(text("LEEME.txt")).toContain("USO INTERNO");
    expect(text("LEEME.txt")).toContain("por Marta Admin");
    expect(text("LEEME.txt")).not.toContain("NO SE HAN ENCONTRADO");

    // The JSON: every row, without what only the server needs.
    const { tablas, archivos, personas } = data();
    expect(tablas.projects).toMatchObject([{ id: project.id, ref: "VTH-26-001" }]);
    expect(tablas.budgetLines!.length).toBeGreaterThan(50);
    expect(archivos).toHaveLength(size.files);
    expect(personas).toEqual([expect.objectContaining({ name: "Marta Admin" })]);
    expect(text("datos.json")).not.toMatch(/athname"|sha256|passwordHash|tenants\/.+\/projects/);

    // The workbook: the portal's own figures.
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(zip["datos.xlsx"]!.slice().buffer as ArrayBuffer);
    const rows = (name: string) => {
      // Rows and cells count from 1.
      const [, head, ...body] = book.getWorksheet(name)!.getSheetValues() as unknown[][];
      return body.map((row) => Object.fromEntries((head!.slice(1) as string[]).map((h, i) => [h, row[i + 1]])));
    };
    const current = await obra.getObra(ctx, project.id);
    const [revision] = rows("Revisiones");
    expect(revision!["Precio de los capítulos (sin IVA)"]).toBe(current.budget!.totalCents / 100);
    expect(rows("Hitos").map((h) => [h.Hito, h["Importe (sin IVA)"]])).toEqual((await hitos.listHitos(ctx, project.id)).map((h) => [h.code, h.amountCents / 100]));
    expect(rows("Proyecto")).toContainEqual({ Dato: "Referencia", Valor: "VTH-26-001" });
    expect(rows("Pedidos").length).toBe(tablas.purchaseOrders!.length);
    expect(rows("Facturas de proveedores")[0]!.Fecha).toBeInstanceOf(Date);
    expect(rows("Historial").length).toBeGreaterThan(10);
    expect(rows("Historial").filter((e) => /^[a-z_]+$/.test(e["Qué"] as string))).toEqual([]);
    expect(rows("Ofertas")[0]!.Estado).toBe("Pendiente de selección");
  });

  it("never takes another project's records, nor another tenant's", { timeout: 60_000 }, async () => {
    const { ctx, project } = await setup();
    const other = await createTestProject(ctx.tenantId, { ref: "VTH-26-002" });
    await storedDocument(ctx, project.id, { title: "Mío" });
    await storedDocument(ctx, other.id, { title: "De otra obra" });
    // A company on both obras: each has its own adhesion to the safety plan.
    await seedSubcontractors(ctx, project.id, { files: true });
    const [paper] = await db.select().from(subcontractorDocuments).where(eq(subcontractorDocuments.projectId, project.id)).limit(1);
    const [elsewhere] = await db.insert(subcontractorDocuments).values({ ...paper!, id: "elsewhere", projectId: other.id }).returning();
    await db.insert(subcontractorDocumentVersions).values({ tenantId: ctx.tenantId, documentId: elsewhere!.id, version: 1, pathname: "elsewhere.pdf", filename: "a.pdf", sizeBytes: 1 });
    files.set("elsewhere.pdf", new Blob(["x"]));
    // The AI found the same file in an order of the other obra.
    await seedObra(ctx, project.id, { files: false });
    await seedPurchasing(ctx, project.id);
    const [order] = await db.select().from(purchaseOrders).limit(1);
    const [document] = await db.insert(purchaseOrderDocuments).values({ tenantId: ctx.tenantId, orderId: order!.id, title: "Pedido" }).returning();
    const [version] = await db.insert(purchaseOrderDocumentVersions).values({ tenantId: ctx.tenantId, documentId: document!.id, version: 1, filename: "a.pdf", pathname: "a.pdf", sizeBytes: 1 }).returning();
    const duplicate = { label: "F-9", orderId: "o", projectId: other.id };
    await db.insert(purchaseDocumentChecks).values({
      tenantId: ctx.tenantId,
      orderId: order!.id,
      documentVersionId: version!.id,
      pathname: "a.pdf",
      label: "a.pdf",
      status: "done",
      findings: [{ kind: "duplicate", detail: null, duplicate }],
    });

    const { paths, data } = await download(ctx, project.id);
    expect(paths.filter((p) => p.startsWith("01"))).toEqual(["01 Documentos/Mío.pdf"]);
    expect(data().tablas.subcontractorDocuments!.map((d) => d.id)).not.toContain("elsewhere");
    expect(data().tablas.purchaseDocumentChecks).toMatchObject([{ findings: [{ kind: "duplicate" }] }]);
    expect(JSON.stringify(data())).not.toContain(other.id);

    const stranger = await setup("VTH-26-001");
    await expect(svc.exportProject(stranger.ctx, project.id)).rejects.toMatchObject({ code: "project_not_found", status: 404 });
    await expect(svc.getExportInfo(stranger.ctx, project.id)).rejects.toMatchObject({ code: "project_not_found", status: 404 });
  });

  it("never takes the workers' medical documents nor a supplier's bank account", async () => {
    const { ctx, project } = await setup();
    await seedSubcontractors(ctx, project.id, { files: true });
    const [worker] = await db.select().from(subcontractorWorkers).limit(1);
    await db.delete(subcontractorDocuments).where(eq(subcontractorDocuments.workerId, worker!.id));
    for (const requirementId of ["aptitud_medica", "renuncia_vigilancia_salud", "tpc"]) {
      const [d] = await db.insert(subcontractorDocuments).values({ tenantId: ctx.tenantId, subcontractorId: worker!.subcontractorId, workerId: worker!.id, requirementId, status: "validated" }).returning();
      await db.insert(subcontractorDocumentVersions).values({ tenantId: ctx.tenantId, documentId: d!.id, version: 1, pathname: `${requirementId}.pdf`, filename: "a.pdf", sizeBytes: 1 });
      files.set(`${requirementId}.pdf`, new Blob(["x"]));
    }
    await db.insert(supplierBankAccounts).values({ tenantId: ctx.tenantId, subcontractorId: worker!.subcontractorId, iban: "ES9121000418450200051332", holder: "Saja" });

    for (const deleted of ["0", "1"]) {
      const { paths, text } = await download(ctx, project.id, { deleted });
      expect(paths.some((p) => p.endsWith("/tpc v1.pdf"))).toBe(true);
      expect([...paths, text("datos.json")].join()).not.toMatch(/aptitud_medica|renuncia_vigilancia|ES9121000418450200051332/);
    }
  });

  it("leaves deleted records out unless asked, and then keeps their files apart", async () => {
    const { ctx, project } = await setup();
    await storedDocument(ctx, project.id, { title: "Plano" });
    const gone = await storedDocument(ctx, project.id, { title: "Plano" });
    expect((await svc.getExportInfo(ctx, project.id)).withDeleted).toBeNull();
    await documents.deleteDocument(ctx, project.id, gone.id);

    const without = await download(ctx, project.id);
    expect(without.paths).toEqual(["datos.xlsx", "datos.json", "01 Documentos/Plano.pdf", "LEEME.txt"]);
    expect(without.data().tablas.projectDocuments).toHaveLength(1);
    expect(without.text("LEEME.txt")).toContain("- Los registros eliminados y sus archivos");

    const withDeleted = await download(ctx, project.id, { deleted: "1" });
    expect(withDeleted.paths).toEqual(["datos.xlsx", "datos.json", "01 Documentos/Plano.pdf", "Eliminados/01 Documentos/Plano.pdf", "LEEME.txt"]);
    expect(withDeleted.data().tablas.projectDocuments).toHaveLength(2);
    expect(await svc.getExportInfo(ctx, project.id)).toMatchObject({ size: { files: 1 }, withDeleted: { files: 2 } });
  });

  it("takes what hangs from a deleted record with it", { timeout: 60_000 }, async () => {
    const { ctx, project } = await setup();
    await seedObra(ctx, project.id, { files: false });
    await seedControl(ctx, project.id);
    await seedSubcontractors(ctx, project.id, { files: false });
    await seedPurchasing(ctx, project.id);
    await seedPurchaseInvoices(ctx, project.id);
    const before = (await download(ctx, project.id)).data().tablas;
    const rectified = new Set(before.purchaseInvoices!.map((i) => i.rectifiesId));
    const invoice = before.purchaseInvoices!.find((i) => i.kind === "invoice" && !rectified.has(i.id))!;
    for (const p of before.purchasePayments!.filter((p) => p.invoiceId === invoice.id)) await invoicesService.deletePayment(ctx, p.id as string);
    await invoicesService.deleteInvoice(ctx, invoice.id as string);

    const live = (await download(ctx, project.id)).data().tablas;
    expect(live.purchaseInvoices).toHaveLength(before.purchaseInvoices!.length - 1);
    expect(before.purchaseInvoiceLines!.some((l) => l.invoiceId === invoice.id)).toBe(true);
    expect(live.purchaseInvoiceLines!.some((l) => l.invoiceId === invoice.id)).toBe(false);
    const all = (await download(ctx, project.id, { deleted: "1" })).data().tablas;
    expect(all.purchaseInvoiceLines).toHaveLength(before.purchaseInvoiceLines!.length);
  });

  it("keeps a replaced invoice among the older versions, and a removed one", async () => {
    const { ctx, project } = await setup();
    await seedObra(ctx, project.id, { files: false });
    const [hito] = await db.select().from(obraHitos).where(eq(obraHitos.code, "H4"));
    const pdf = (text: string) => new File([`%PDF-1.4 ${text}`], "f.pdf", { type: "application/pdf" });
    const upload = (text: string, number: string) => hitos.uploadHitoFile(ctx, project.id, hito!.id, "invoice", { file: pdf(text), date: "2026-06-01", number });
    await upload("uno", "F-1");
    await upload("dos", "F-2");
    const folder = "04 Ventas/H4 Envolvente estanca - Thermochip, cubierta y carpintería e";
    const sales = async () => (await download(ctx, project.id)).paths.filter((p) => p.startsWith("04 Ventas/H4"));
    expect(await sales()).toEqual([`${folder}/Factura F-2.pdf`, `${folder}/versiones anteriores/Factura F-1.pdf`]);

    await hitos.removeHitoFile(ctx, project.id, hito!.id, "invoice");
    expect(await sales()).toEqual([`${folder}/versiones anteriores/Factura F-1.pdf`, `${folder}/versiones anteriores/Factura F-2.pdf`]);
  });

  it("takes an old order's single file only as long as its document isn't deleted", async () => {
    const { ctx, project } = await setup();
    await seedObra(ctx, project.id, { files: false });
    await seedSubcontractors(ctx, project.id, { files: false });
    await seedPurchasing(ctx, project.id);
    const [order] = await db.update(purchaseOrders).set({ filePathname: "old.pdf", fileName: "pedido.pdf", fileSizeBytes: 1 }).where(eq(purchaseOrders.number, 1)).returning();
    files.set("old.pdf", new Blob(["x"]));
    const orderFiles = async (deleted: string) => (await download(ctx, project.id, { deleted })).paths.filter((p) => p.includes("PED-001"));
    expect(await orderFiles("0")).toEqual([expect.stringMatching(/^05 Compras\/PED-001 .+\/Documentos\/pedido\.pdf$/)]);

    const [document] = await db.insert(purchaseOrderDocuments).values({ tenantId: ctx.tenantId, orderId: order!.id, title: "Pedido" }).returning();
    await db.insert(purchaseOrderDocumentVersions).values({ tenantId: ctx.tenantId, documentId: document!.id, version: 1, filename: "pedido.pdf", pathname: "old.pdf", sizeBytes: 1 });
    expect(await orderFiles("0")).toEqual([expect.stringMatching(/Documentos\/Pedido v1\.pdf$/)]);
    await purchaseDocuments.deleteOrderDocument(ctx, order!.id, document!.id);
    expect(await orderFiles("0")).toEqual([]);
    expect(await orderFiles("1")).toEqual([expect.stringMatching(/^Eliminados\/05 Compras\/PED-001 .+\/Pedido v1\.pdf$/)]);
  });

  it("goes on without a file the store no longer has, and says which", async () => {
    const { ctx, project } = await setup();
    const lost = await storedDocument(ctx, project.id, { title: "Perdido" });
    await storedDocument(ctx, project.id, { title: "Plano" });
    files.delete(lost.pathname);

    const { paths, text } = await download(ctx, project.id);
    expect(paths).toEqual(["datos.xlsx", "datos.json", "01 Documentos/Plano.pdf", "LEEME.txt"]);
    expect(text("LEEME.txt")).toMatch(/ARCHIVOS QUE NO SE HAN ENCONTRADO\r\n- 01 Documentos\/Perdido\.pdf/);
  });

  it("comes in parts when it is big, the records in the first", async () => {
    const { ctx, project } = await setup();
    for (const title of ["A", "B", "C"]) await storedDocument(ctx, project.id, { title, sizeBytes: 300 * 1024 * 1024 });

    expect((await svc.getExportInfo(ctx, project.id)).size.parts).toHaveLength(3);
    const second = await download(ctx, project.id, { part: "2" });
    expect(second.filename).toBe(`VTH-26-001_${todayInSpain()}_parte-2-de-3.zip`);
    expect(second.paths).toEqual(["01 Documentos/B.pdf", "LEEME.txt"]);
    expect(second.text("LEEME.txt")).toContain("Parte 2 de 3");
    expect((await download(ctx, project.id)).paths).toEqual(["datos.xlsx", "datos.json", "01 Documentos/A.pdf", "LEEME.txt"]);
    for (const part of ["4", "0", "x", "1.5"]) await expect(svc.exportProject(ctx, project.id, { part })).rejects.toMatchObject({ code: "invalid_input", status: 400 });
  });

  it("takes the name it is given, made safe, and the part's number after it", async () => {
    const { ctx, project } = await setup();
    const own = `VTH-26-001_${todayInSpain()}.zip`;
    const named = async (name: unknown, input = {}) => (await download(ctx, project.id, { name, ...input })).filename;
    expect(await named("  Casa Muñoz.ZIP ")).toBe("Casa Muñoz.zip");
    expect(await named("../obra: final?")).toBe("-obra - final-.zip");
    for (const blank of ["", "  ", ".zip", undefined]) expect(await named(blank)).toBe(own);
    await expect(named("x".repeat(121))).rejects.toMatchObject({ code: "invalid_input", status: 400 });

    for (const title of ["A", "B"]) await storedDocument(ctx, project.id, { title, sizeBytes: 300 * 1024 * 1024 });
    expect(await named("Archivo", { part: "2" })).toBe("Archivo_parte-2-de-2.zip");
  });

  it("works for a project with nothing in it, and not for a deleted one", async () => {
    const { ctx, project } = await setup();
    expect(await svc.getExportInfo(ctx, project.id)).toEqual({ name: `VTH-26-001_${todayInSpain()}`, size: { files: 0, sizeBytes: 0, parts: [{ files: 0, sizeBytes: 0 }] }, withDeleted: null, last: null });
    expect((await download(ctx, project.id)).paths).toEqual(["datos.xlsx", "datos.json", "LEEME.txt"]);
    await projectsService.deleteProject(ctx, project.id);
    await expect(svc.exportProject(ctx, project.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe("who downloads", () => {
  it("is an admin only", async () => {
    const { ctx, project } = await setup();
    for (const role of ["manager", "administration", "viewer"] as const) {
      await expect(svc.exportProject({ ...ctx, role }, project.id)).rejects.toMatchObject({ code: "forbidden", status: 403 });
      await expect(svc.getExportInfo({ ...ctx, role }, project.id)).rejects.toMatchObject({ code: "forbidden", status: 403 });
    }
    expect(await db.$count(projectExports)).toBe(0);
  });

  it("is recorded, and the dialog names the last one", async () => {
    const { ctx, project } = await setup();
    await storedDocument(ctx, project.id);
    await download(ctx, project.id, { deleted: "1" });
    expect(await db.select().from(projectExports)).toMatchObject([
      { projectId: project.id, tenantId: ctx.tenantId, createdById: ctx.userId, part: 1, parts: 1, includesDeleted: true, files: 1, sizeBytes: 1024 },
    ]);
    expect((await svc.getExportInfo(ctx, project.id)).last).toEqual({ at: expect.any(String), by: "Marta Admin" });
  });
});

describe("placing the files", () => {
  it("gives files of the same name different paths, always the same ones", async () => {
    const { ctx, project } = await setup();
    const at = new Date("2026-05-01T10:00:00Z");
    for (let i = 0; i < 3; i++) await createTestPhoto(ctx.tenantId, project.id, { caption: i === 1 ? "FACHADA" : "Fachada", createdAt: at, takenOn: null });
    const plan = async () => planFiles(await db.transaction((tx) => loadProjectRecords(tx, ctx.tenantId, project.id)));
    const first = await plan();
    expect(first.map((f) => f.path)).toEqual(["02 Fotos/2026-05-01 FACHADA.jpg", "02 Fotos/2026-05-01 Fachada (2).jpg", "02 Fotos/2026-05-01 Fachada (3).jpg"]);
    expect(await plan()).toEqual(first);
  });

  it("names an incident's file by its incident", async () => {
    const { ctx, project } = await setup();
    await seedObra(ctx, project.id, { files: false });
    const { issueId: id } = await construction.createIssue(ctx, project.id, { kind: "issue", occurredOn: todayInSpain(), chapterCode: "05", description: "Grieta", party: "own" });
    await construction.addIssueFile(ctx, project.id, id, { file: new File(["%PDF-1.4"], "../informe final.pdf", { type: "application/pdf" }) });
    expect((await download(ctx, project.id)).paths).toContain("06 Incidencias/INC-001/-informe final.pdf");
  });

  it("splits by size and by number, a file bigger than a part alone", () => {
    const file = (sizeBytes: number) => ({ sizeBytes }) as ExportFile;
    const sizes = (list: number[], options: Parameters<typeof splitParts>[1]) => splitParts(list.map(file), options).map((part) => part.map((f) => f.sizeBytes));
    expect(sizes([4, 4, 4, 20, 1, 9], { maxBytes: 10 })).toEqual([[4, 4], [4], [20], [1, 9]]);
    expect(sizes([1, 1, 1], { maxFiles: 2 })).toEqual([[1, 1], [1]]);
    expect(sizes([], {})).toEqual([[]]);
  });
});
