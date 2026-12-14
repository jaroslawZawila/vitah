import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, resetDatabase } from "@repo/db/testing";
import { purchaseInvoicesService, purchasingService, subcontractorsService } from "@repo/core";
import { files } from "@repo/core/testing";
import { apiRequest, routeParams, seededObraProject, staffToken } from "../../../../../test/api";
import { GET as listQuotes } from "./route";
import { GET as getQuote } from "./[quoteId]/route";
import { POST as addFiles } from "./[quoteId]/files/route";
import { GET as getFile } from "./[quoteId]/files/[fileId]/route";
import { POST as registerOffer } from "./[quoteId]/offers/route";
import { POST as cancelQuote } from "./[quoteId]/cancel/route";
import { POST as createQuote } from "../../projects/[id]/purchases/quotes/route";
import { GET as quoteForm } from "../../projects/[id]/purchases/quotes/form/route";
import { GET as projectOffers } from "../../projects/[id]/purchases/offers/route";
import { POST as approve } from "../offers/[offerId]/approve/route";
import { POST as cancelOffer } from "../offers/[offerId]/cancel/route";
import { GET as approvedOffers } from "../offers/approved/route";
import { GET as bankAccounts, POST as setBankAccount } from "../suppliers/[subcontractorId]/bank-accounts/route";
import { POST as verifyAccount } from "../bank-accounts/[accountId]/verify/route";
import { POST as review } from "../invoices/[invoiceId]/review/route";
import { GET as remittances, POST as createRemittance } from "../remittances/route";
import { GET as remittanceForm } from "../remittances/form/route";
import { GET as getRemittance } from "../remittances/[remittanceId]/route";
import { GET as remittanceFile } from "../remittances/[remittanceId]/file/route";
import { POST as resolveTransfer } from "../remittances/transfers/[lineId]/route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

const IBAN = "ES9121000418450200051332";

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
  return { tenant, project, supplierId, lineageId, ctx };
}

const multipart = (data: Record<string, unknown>, parts: File[]) => {
  const form = new FormData();
  form.set("data", JSON.stringify(data));
  for (const part of parts) form.append("files", part);
  return form;
};
const pdf = () => new File(["%PDF-1.4 oferta"], "oferta.pdf", { type: "application/pdf" });
const eml = () =>
  new File(["From: a@example.com\r\n\r\nHola"], "correo.eml", {
    type: "message/rfc822",
  });

describe("/api/v1 quote requests and offers", () => {
  it("Administración asks and registers; the técnico approves, which makes the order", async () => {
    const { tenant, project, supplierId, lineageId } = await setup();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { token: tech } = await staffToken(tenant.id, "manager");
    const { token: viewer } = await staffToken(tenant.id, "viewer");

    expect((await quoteForm(apiRequest(office), routeParams({ id: project.id }))).status).toBe(200);
    const body = {
      subcontractorId: supplierId,
      kind: "subcontract",
      subjectCode: "EST",
      subject: "Estructura",
      requestedOn: "2026-11-02",
    };
    const missing = await createQuote(
      apiRequest(office, { method: "POST", body: multipart(body, [pdf()]) }),
      routeParams({ id: project.id }),
    );
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "missing_documents" });
    expect(
      (
        await createQuote(
          apiRequest(viewer, {
            method: "POST",
            body: multipart(body, [pdf(), eml()]),
          }),
          routeParams({ id: project.id }),
        )
      ).status,
    ).toBe(403);
    // A manager may ask too, as an admin (CV-01).
    expect(
      (
        await createQuote(
          apiRequest(tech, {
            method: "POST",
            body: multipart({ ...body, subject: "Otra" }, [pdf(), eml()]),
          }),
          routeParams({ id: project.id }),
        )
      ).status,
    ).toBe(201);
    const created = await createQuote(
      apiRequest(office, {
        method: "POST",
        body: multipart(body, [pdf(), eml()]),
      }),
      routeParams({ id: project.id }),
    );
    expect(created.status).toBe(201);
    const { quoteId } = await created.json();

    const plan = () => new File(["%PDF-1.4 plano"], "plano.pdf", { type: "application/pdf" });
    const added = await addFiles(
      apiRequest(office, { method: "POST", body: multipart({}, [plan()]) }),
      routeParams({ quoteId }),
    );
    expect(added.status).toBe(201);
    expect(await added.json()).toEqual({ files: 1 });
    // Sent again (CV-04): the same answer, the file kept once.
    const again = await addFiles(
      apiRequest(office, { method: "POST", body: multipart({}, [plan()]) }),
      routeParams({ quoteId }),
    );
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual({ files: 1 });
    const offered = await registerOffer(
      apiRequest(office, {
        method: "POST",
        body: {
          receivedOn: "2026-11-10",
          lines: [{ lineageId, amountCents: 76_000_00 }],
        },
      }),
      routeParams({ quoteId }),
    );
    expect(offered.status).toBe(201);
    const { offerId, code } = await offered.json();
    expect(code).toBe("EST-PRV001-001");

    const quote = await (await getQuote(apiRequest(viewer), routeParams({ quoteId }))).json();
    expect(quote.files).toHaveLength(3);
    const file = await getFile(apiRequest(viewer), routeParams({ quoteId, fileId: quote.files[0].id }));
    expect(file.status).toBe(200);
    expect(
      (await (await listQuotes(apiRequest(viewer, { query: `?projectId=${project.id}` }))).json()).quotes,
    ).toHaveLength(2);

    expect((await approve(apiRequest(office, { method: "POST" }), routeParams({ offerId }))).status).toBe(403);
    const approved = await approve(apiRequest(tech, { method: "POST" }), routeParams({ offerId }));
    expect(approved.status).toBe(200);
    const { orderId } = await approved.json();
    expect((await approve(apiRequest(tech, { method: "POST" }), routeParams({ offerId }))).status).toBe(200);

    const offers = await (await projectOffers(apiRequest(tech), routeParams({ id: project.id }))).json();
    expect(offers.offers[0]).toMatchObject({
      status: "approved",
      order: { id: orderId, status: "pending" },
    });
    const inbox = await (await approvedOffers(apiRequest(office))).json();
    expect(inbox.offers.map((o: { code: string }) => o.code)).toEqual(["EST-PRV001-001"]);
    expect((await cancelOffer(apiRequest(office, { method: "POST" }), routeParams({ offerId }))).status).toBe(409);
    expect((await cancelQuote(apiRequest(office, { method: "POST" }), routeParams({ quoteId }))).status).toBe(409);
  });

  it("take the subject's code from the chapter and the kind from the supplier; the form lists the chapters", async () => {
    const { tenant, project, supplierId } = await setup();
    const { token: office } = await staffToken(tenant.id, "administration");
    const form = await (await quoteForm(apiRequest(office), routeParams({ id: project.id }))).json();
    expect(form.chapters).toHaveLength(19);
    expect(form.chapters[2]).toEqual({ code: "03", name: "Estructura Steel Frame e ingeniería BIM", subjectCode: "EST" });

    const body = { subcontractorId: supplierId, subject: "Estructura", requestedOn: "2026-11-02", saveIncomplete: true };
    const ask = (data: Record<string, unknown>) =>
      createQuote(apiRequest(office, { method: "POST", body: data }), routeParams({ id: project.id }));
    const created = await ask({ ...body, chapterCode: "03" });
    expect(created.status).toBe(201);
    const { quoteId } = await created.json();
    expect(await (await getQuote(apiRequest(office), routeParams({ quoteId }))).json()).toMatchObject({
      subjectCode: "EST",
      kind: "subcontract",
    });
    // Chapter 20 is the reserve; and a request needs its chapter (or an older client's code).
    const reserve = await ask({ ...body, chapterCode: "20" });
    expect(reserve.status).toBe(400);
    expect(await reserve.json()).toEqual({ error: "invalid_input" });
    const neither = await ask(body);
    expect(neither.status).toBe(400);
    expect(await neither.json()).toEqual({ error: "missing_fields" });
  });

  it("are the tenant's own", async () => {
    const { tenant, project, supplierId } = await setup();
    const { token: office } = await staffToken(tenant.id, "administration");
    const body = {
      subcontractorId: supplierId,
      kind: "material",
      subjectCode: "EST",
      subject: "Estructura",
      requestedOn: "2026-11-02",
      saveIncomplete: true,
    };
    const { quoteId } = await (
      await createQuote(apiRequest(office, { method: "POST", body }), routeParams({ id: project.id }))
    ).json();
    const other = await setup();
    const { token: stranger } = await staffToken(other.tenant.id, "administration");
    expect((await getQuote(apiRequest(stranger), routeParams({ quoteId }))).status).toBe(404);
    expect(
      (await createQuote(apiRequest(stranger, { method: "POST", body }), routeParams({ id: project.id }))).status,
    ).toBe(404);
  });
});

describe("/api/v1 bank accounts, invoice review and remittances", () => {
  it("prepares a remittance of an approved invoice with a verified account, and confirms its transfer", async () => {
    const { tenant, project, supplierId, lineageId, ctx } = await setup();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { token: viewer } = await staffToken(tenant.id, "viewer");
    const { orderId } = await purchasingService.createPurchase(ctx, project.id, {
      kind: "subcontract",
      subcontractorId: supplierId,
      description: "Estructura",
      status: "contracted",
      orderedOn: "2026-11-01",
      lines: [{ lineageId, amountCents: 100_000 }],
    });
    const { invoiceId } = await purchaseInvoicesService.createInvoice(ctx, orderId, {
      number: "F-1",
      issuedOn: "2026-11-10",
      baseCents: 50_000,
    });

    const bad = await setBankAccount(
      apiRequest(office, {
        method: "POST",
        body: { iban: "ES00", holder: "X" },
      }),
      routeParams({ subcontractorId: supplierId }),
    );
    expect(await bad.json()).toEqual({ error: "invalid_iban" });
    const { accountId } = await (
      await setBankAccount(
        apiRequest(office, {
          method: "POST",
          body: { iban: IBAN, holder: "Perfiles Norte S.L." },
        }),
        routeParams({ subcontractorId: supplierId }),
      )
    ).json();
    expect(
      (
        await verifyAccount(
          apiRequest(office, { method: "POST", body: { note: "Llamada" } }),
          routeParams({ accountId }),
        )
      ).status,
    ).toBe(200);
    const accounts = await (
      await bankAccounts(apiRequest(viewer), routeParams({ subcontractorId: supplierId }))
    ).json();
    expect(accounts.accounts[0].iban).not.toBe(IBAN);

    const blocked = await createRemittance(
      apiRequest(office, {
        method: "POST",
        body: {
          invoiceIds: [invoiceId],
          requestedOn: "2026-12-02",
          debtorName: "Empresa",
          debtorIban: IBAN,
        },
      }),
    );
    expect(await blocked.json()).toEqual({ error: "not_approved" });
    expect(
      (await review(apiRequest(office, { method: "POST", body: { decision: "approve" } }), routeParams({ invoiceId })))
        .status,
    ).toBe(200);
    const form = await (await remittanceForm(apiRequest(office))).json();
    expect(form.invoices[0]).toMatchObject({ invoiceId, blocked: null });

    const created = await createRemittance(
      apiRequest(office, {
        method: "POST",
        body: {
          invoiceIds: [invoiceId],
          requestedOn: "2026-12-02",
          debtorName: "Empresa",
          debtorIban: IBAN,
        },
      }),
    );
    expect(created.status).toBe(201);
    const { remittanceId } = await created.json();
    expect((await (await remittances(apiRequest(viewer))).json()).remittances).toHaveLength(1);
    expect((await remittanceFile(apiRequest(viewer), routeParams({ remittanceId }))).status).toBe(403);
    const xml = await remittanceFile(apiRequest(office), routeParams({ remittanceId }));
    expect(xml.status).toBe(200);
    expect(await xml.text()).toContain("pain.001.001.03");

    const detail = await (await getRemittance(apiRequest(office), routeParams({ remittanceId }))).json();
    const executed = await resolveTransfer(
      apiRequest(office, {
        method: "POST",
        body: { result: "executed", paidOn: "2026-11-27" },
      }),
      routeParams({ lineId: detail.transfers[0].id }),
    );
    expect(await executed.json()).toEqual({
      lineId: detail.transfers[0].id,
      status: "executed",
    });
    expect((await purchaseInvoicesService.getInvoice(ctx, invoiceId)).payments).toHaveLength(1);
  });
});
