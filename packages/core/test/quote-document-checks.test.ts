import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db, eq, projects, purchaseDocumentChecks, supplierQuoteFiles, tenants } from "@repo/db";
import {
  budgetService,
  purchaseChecksService as svc,
  purchaseDocumentsService,
  purchasingService,
  subcontractorsService,
  supplierQuotesService as quotes,
  type Ctx,
} from "../src";
import { structuredCall } from "../src/budget-ai/claude";
import { files } from "../src/testing";
import { framerDraft } from "./budget-fixture";

// CV-05 «La IA solo avisa»: the AI's review of a quote request's PDFs and e-mails. Claude is mocked.

vi.mock("../src/storage", () => import("../src/testing"));
vi.mock("../src/budget-ai/claude", async (importActual) => ({
  ...(await importActual<typeof import("../src/budget-ai/claude")>()),
  structuredCall: vi.fn(),
}));
const claude = vi.mocked(structuredCall);

const pdf = (content: string, name = "oferta.pdf") => new File([`%PDF-1.7 ${content}`], name, { type: "application/pdf" });
const eml = (body = "Adjuntamos la oferta de estructura: 76.000 € sin IVA.", name = "correo.eml") =>
  new File([`From: Perfiles Norte <compras@perfilesnorte.es>\r\nSubject: Oferta estructura\r\n\r\n${body}`], name, {
    type: "message/rfc822",
  });
/** An Outlook .msg: an OLE compound file, which the AI doesn't read. */
const msg = (name = "correo.msg") =>
  new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3])], name, { type: "application/vnd.ms-outlook" });

/** An obra with an accepted budget, a supplier, and Administración, the técnico and a viewer. */
async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: Ctx["role"], name?: string): Promise<Ctx> => ({
    tenantId: tenant.id,
    userId: (await createTestUser(tenant.id, { role: r, name })).id,
    role: r,
  });
  const admin = await role("admin");
  const office = await role("administration", "Olga Oficina");
  const viewer = await role("viewer");
  const project = await createTestProject(tenant.id, { ref: `VTH-${tenant.id.slice(0, 4)}`, address: "Barrio Caviedes 12" });
  const { revisionId } = await framerDraft(admin, project.id, ["01"]);
  await budgetService.acceptRevision(admin, project.id, revisionId, {}, { unissued: true });
  const { id: supplierId } = await subcontractorsService.createSubcontractor(admin, {
    kind: "company",
    legalName: "Perfiles Norte S.L.",
    taxId: "B39123450",
    address: "Polígono Raos 4",
    postalCode: "39600",
    city: "Maliaño",
  });
  const form = await purchasingService.getPurchaseForm(admin, project.id);
  const lineageId = form.chapters[0]!.lines[0]!.lineageId;
  const newQuote = (files: File[], subjectCode = "EST") =>
    quotes.createQuote(
      office,
      project.id,
      { subcontractorId: supplierId, kind: "subcontract", subjectCode, subject: "Estructura LSF", requestedOn: "2026-11-02", saveIncomplete: true },
      files,
    );
  const newOffer = (quoteId: string, files: File[], amountCents = 7_600_000) =>
    quotes.registerOffer(office, quoteId, { receivedOn: "2026-11-10", lines: [{ lineageId, amountCents }] }, files);
  return { tenant, admin, office, viewer, project, supplierId, newQuote, newOffer };
}

/** Queues what was uploaded and reviews it, as the portal does after an upload's response. */
async function review(ctx: Ctx) {
  await svc.queueNewChecks(ctx);
  return svc.runPendingChecks(ctx);
}

const amountWarning = {
  kind: "amount_mismatch" as const,
  detail_es: "La oferta dice 80.000 €; el registro, 76.000 €.",
  detail_en: "The offer says €80,000; the record, €76,000.",
};

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  claude.mockReset().mockResolvedValue({ findings: [] });
});

afterEach(() => vi.useRealTimers());

describe("the AI's review of a quote request's files", () => {
  it("queues every upload of the folder: the request's, files added, and an offer's, labelled with its code", async () => {
    const s = await setup();
    const { quoteId } = await s.newQuote([pdf("solicitud", "solicitud.pdf"), eml()]);
    await svc.queueNewChecks(s.office);
    expect((await quotes.getQuote(s.viewer, quoteId)).checks.map((c) => [c.subject, c.label, c.status]).sort()).toEqual([
      ["quote_file", "correo.eml", "pending"],
      ["quote_file", "solicitud.pdf", "pending"],
    ]);

    await quotes.addQuoteFiles(s.office, quoteId, [pdf("planos", "planos.pdf")]);
    const { code } = await s.newOffer(quoteId, [pdf("oferta")]);
    await svc.queueNewChecks(s.office);
    await svc.queueNewChecks(s.office);
    const labels = (await quotes.getQuote(s.office, quoteId)).checks.map((c) => c.label).sort();
    expect(labels).toEqual(["correo.eml", "planos.pdf", "solicitud.pdf", `${code} · oferta.pdf`].sort());
    // A quote file's check has no order: the order's pages never show it.
    const rows = await db.select().from(purchaseDocumentChecks);
    expect(rows.every((r) => r.orderId === null && r.quoteFileId !== null)).toBe(true);
  });

  it("reads an offer's PDF against the request and the offer, keeps its warnings and counts them on the offer", async () => {
    const s = await setup();
    const { quoteId } = await s.newQuote([]);
    const { offerId, code } = await s.newOffer(quoteId, [pdf("oferta")]);
    claude.mockResolvedValueOnce({ findings: [amountWarning] });
    expect(await review(s.office)).toBe(1);

    const [options, context] = claude.mock.calls[0]!;
    expect(options).toMatchObject({ model: "claude-haiku-4-5-20251001", fallback: false });
    expect(options.content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
    const facts = JSON.stringify(options.content[1]);
    expect(facts).toContain(`Obra: VTH-${s.tenant.id.slice(0, 4)}, Barrio Caviedes 12`);
    expect(facts).toContain("Perfiles Norte S.L. (CIF/NIF B39123450)");
    expect(facts).toContain("Solicitud de oferta EST · Estructura LSF (subcontrata), pedida el 2026-11-02");
    expect(facts).toContain(`Oferta ${code} recibida el 2026-11-10: importe 76000.00 € sin IVA`);
    expect(context).toMatchObject({ tenantId: s.tenant.id, projectId: s.project.id, generationId: null, purpose: "purchase.quote_check" });

    const detail = await quotes.getQuote(s.viewer, quoteId);
    expect(detail.checks).toMatchObject([
      {
        subject: "quote_file",
        status: "done",
        findings: [{ kind: "amount_mismatch", detail: { es: amountWarning.detail_es, en: amountWarning.detail_en } }],
      },
    ]);
    expect(detail.offers).toMatchObject([{ id: offerId, warnings: 1 }]);
    // The técnico sees it where they approve, and approving is never blocked.
    expect((await quotes.listProjectOffers(s.admin, s.project.id)).offers).toMatchObject([{ id: offerId, warnings: 1 }]);

    // «Visto»: go on as it is. The warning stays, the offer has none open.
    await svc.dismissCheck(s.office, detail.checks[0]!.id);
    const seen = await quotes.getQuote(s.office, quoteId);
    expect(seen.checks[0]).toMatchObject({ dismissedAt: expect.any(String), dismissedBy: "Olga Oficina", findings: [{ kind: "amount_mismatch" }] });
    expect(seen.offers[0]!.warnings).toBe(0);
    await expect(quotes.approveOffer(s.admin, offerId)).resolves.toMatchObject({ offerId });
  });

  it("reads an .eml as its text, and only looks for a duplicate of an Outlook .msg", async () => {
    const s = await setup();
    const { quoteId } = await s.newQuote([eml(), msg()]);
    expect(await review(s.office)).toBe(2);
    expect(claude).toHaveBeenCalledTimes(1);
    const [options] = claude.mock.calls[0]!;
    expect(options.content[0]).toMatchObject({ type: "text" });
    const mail = JSON.stringify(options.content[0]);
    expect(mail).toContain("De: Perfiles Norte <compras@perfilesnorte.es>");
    expect(mail).toContain("Adjuntamos la oferta de estructura: 76.000 € sin IVA.");
    expect(JSON.stringify(options.content[1])).toContain("Archivo: correo.eml (correo electrónico)");

    const checks = (await quotes.getQuote(s.office, quoteId)).checks;
    expect(checks.map((c) => [c.label, c.status, c.reason]).sort()).toEqual([
      ["correo.eml", "done", null],
      ["correo.msg", "skipped", "unsupported"],
    ]);
    // Never taken again on its own (unlike one skipped for the AI limit), but it can be asked for.
    expect(await svc.runPendingChecks(s.office)).toBe(0);
    const unread = checks.find((c) => c.reason === "unsupported")!;
    // Settled as it is: its warnings (a duplicate, say) can be marked as seen.
    expect(await svc.dismissCheck(s.office, unread.id)).toEqual({ checkId: unread.id });
    await svc.recheckDocument(s.office, unread.id);
    expect(await svc.runPendingChecks(s.office)).toBe(1);
    expect(claude).toHaveBeenCalledTimes(1);
  });

  it("warns of the same offer file in another request, not of the same request PDF sent to several suppliers", async () => {
    const s = await setup();
    const { quoteId: first } = await s.newQuote([pdf("pliego", "pliego.pdf")]);
    const { code } = await s.newOffer(first, [pdf("misma oferta")]);
    await review(s.office);
    const { quoteId: second } = await s.newQuote([pdf("pliego", "pliego.pdf")], "CIM");
    await s.newOffer(second, [pdf("misma oferta")]);
    await review(s.office);

    const checks = (await quotes.getQuote(s.office, second)).checks;
    const request = checks.find((c) => c.label === "pliego.pdf")!;
    const offer = checks.find((c) => c.label !== "pliego.pdf")!;
    expect(request.findings).toEqual([]);
    expect(offer.findings).toEqual([
      { kind: "duplicate", detail: null, duplicate: { label: `${code} · oferta.pdf`, projectId: s.project.id, quoteId: first } },
    ]);

    // The offer's PDF kept again on the order its approval made is that order's document, no duplicate.
    const [firstOffer] = (await quotes.getQuote(s.office, first)).offers;
    const { orderId } = await quotes.approveOffer(s.admin, firstOffer!.id);
    await purchaseDocumentsService.addOrderDocument(s.admin, orderId, { title: "Oferta aceptada", file: pdf("misma oferta") });
    await review(s.admin);
    expect((await purchasingService.getPurchase(s.admin, orderId)).checks).toMatchObject([{ label: "Oferta aceptada · v1", findings: [] }]);
  });

  it("warns of an offer registered twice in the same request, not of a reply kept in the request and with its offer", async () => {
    const s = await setup();
    const { quoteId } = await s.newQuote([eml("Respuesta del proveedor")]);
    const { code } = await s.newOffer(quoteId, [pdf("misma oferta"), eml("Respuesta del proveedor")]);
    await s.newOffer(quoteId, [pdf("misma oferta")], 7_500_000);
    await review(s.office);
    const byLabel = new Map((await quotes.getQuote(s.office, quoteId)).checks.map((c) => [c.label, c.findings]));
    expect(byLabel.get("correo.eml")).toEqual([]);
    expect(byLabel.get(`${code} · correo.eml`)).toEqual([]);
    const second = [...byLabel.entries()].find(([label]) => label.endsWith("oferta.pdf") && !label.startsWith(code))!;
    expect(second[1]).toEqual([{ kind: "duplicate", detail: null, duplicate: { label: `${code} · oferta.pdf`, projectId: s.project.id, quoteId } }]);
  });

  it("past the monthly AI limit looks for duplicates only, and reviews them once there is room", async () => {
    const s = await setup();
    await db.update(tenants).set({ aiMonthlyLimitCents: 0 }).where(eq(tenants.id, s.tenant.id));
    const { quoteId } = await s.newQuote([pdf("solicitud"), eml()]);
    expect(await review(s.office)).toBe(2);
    expect(claude).not.toHaveBeenCalled();
    expect((await quotes.getQuote(s.office, quoteId)).checks.map((c) => [c.status, c.reason])).toEqual([
      ["skipped", "ai_limit"],
      ["skipped", "ai_limit"],
    ]);
    // Still to be reviewed: nothing to mark as seen yet.
    const [waiting] = (await quotes.getQuote(s.office, quoteId)).checks;
    await expect(svc.dismissCheck(s.office, waiting!.id)).rejects.toMatchObject({ code: "invalid_state" });

    await db.update(tenants).set({ aiMonthlyLimitCents: null }).where(eq(tenants.id, s.tenant.id));
    expect(await svc.runPendingChecks(s.office)).toBe(2);
    expect(claude).toHaveBeenCalledTimes(2);
    expect((await quotes.getQuote(s.office, quoteId)).checks.every((c) => c.status === "done")).toBe(true);
  });

  it("is asked again or marked as seen by who keeps the folder (Administración, admins); viewers only read", async () => {
    const s = await setup();
    const { quoteId } = await s.newQuote([pdf("solicitud")]);
    claude.mockResolvedValueOnce({ findings: [{ kind: "unreadable", detail_es: "En blanco", detail_en: "Blank" }] });
    await review(s.office);
    const [check] = (await quotes.getQuote(s.office, quoteId)).checks;

    await expect(svc.dismissCheck(s.viewer, check!.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(svc.recheckDocument(s.viewer, check!.id)).rejects.toMatchObject({ code: "forbidden" });
    expect(await svc.dismissCheck(s.admin, check!.id)).toEqual({ checkId: check!.id });
    // Corrected (or not): asked again, it waits for the next run with its warnings cleared.
    expect(await svc.recheckDocument(s.office, check!.id)).toEqual({ checkId: check!.id });
    expect((await quotes.getQuote(s.office, quoteId)).checks[0]).toMatchObject({ status: "pending", findings: [], dismissedAt: null });
    await expect(svc.dismissCheck(s.office, check!.id)).rejects.toMatchObject({ code: "invalid_state" });
    await svc.runPendingChecks(s.office);
    expect((await quotes.getQuote(s.office, quoteId)).checks[0]).toMatchObject({ status: "done", findings: [] });
  });

  it("keeps tenants apart", async () => {
    const s = await setup();
    const other = await setup();
    const { quoteId } = await s.newQuote([pdf("solicitud")]);
    await svc.queueNewChecks(s.office);
    // Another tenant's run never takes this tenant's checks, nor can it act on them.
    expect(await review(other.office)).toBe(0);
    const [check] = (await quotes.getQuote(s.office, quoteId)).checks;
    expect(check!.status).toBe("pending");
    await expect(svc.recheckDocument(other.office, check!.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(svc.dismissCheck(other.admin, check!.id)).rejects.toMatchObject({ code: "not_found" });
    // The same file in another tenant is no duplicate.
    await other.newQuote([]).then(({ quoteId: q }) => other.newOffer(q, [pdf("solicitud")]));
    await review(other.office);
    await review(s.office);
    expect((await db.select().from(purchaseDocumentChecks)).every((c) => (c.findings as unknown[]).length === 0)).toBe(true);
  });

  it("skips a deleted obra: its files are not queued, reviewed or shown", async () => {
    const s = await setup();
    const { quoteId } = await s.newQuote([pdf("en cola")]);
    await svc.queueNewChecks(s.office);
    await quotes.addQuoteFiles(s.office, quoteId, [pdf("sin cola", "sin-cola.pdf")]);
    const [queued] = await db.select().from(purchaseDocumentChecks);
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, s.project.id));
    await svc.queueNewChecks(s.office);
    expect(await db.select().from(purchaseDocumentChecks)).toHaveLength(1);
    expect(await svc.runPendingChecks(s.office)).toBe(0);
    expect(claude).not.toHaveBeenCalled();
    await expect(svc.recheckDocument(s.office, queued!.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("leaves a quote file from before the last day to be asked for", async () => {
    const s = await setup();
    await s.newQuote([pdf("antigua")]);
    await db.update(supplierQuoteFiles).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) });
    expect(await review(s.office)).toBe(0);
    expect(await db.select().from(purchaseDocumentChecks)).toEqual([]);
  });
});
