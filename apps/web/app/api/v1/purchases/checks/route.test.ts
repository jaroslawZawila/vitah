import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestUser, resetDatabase } from "@repo/db/testing";
import { db, eq, purchaseDocumentChecks } from "@repo/db";
import { purchasingService, subcontractorsService } from "@repo/core";
import { files } from "@repo/core/testing";
import { apiRequest, routeParams, seededObraProject, staffToken } from "../../../../../test/api";
import { POST as addDocument } from "../[orderId]/documents/route";
import { GET as getOrder } from "../[orderId]/route";
import { POST as recheck } from "./[checkId]/recheck/route";
import { POST as dismiss } from "./[checkId]/dismiss/route";
import { POST as createQuote } from "../../projects/[id]/purchases/quotes/route";
import { GET as getQuote } from "../quotes/[quoteId]/route";
import { POST as addQuoteFiles } from "../quotes/[quoteId]/files/route";
import { POST as registerOffer } from "../quotes/[quoteId]/offers/route";

vi.mock("@repo/auth", () => ({ auth: vi.fn() }));
vi.mock("@repo/core/storage", () => import("@repo/core/testing"));

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

async function setup() {
  const { tenant, project } = await seededObraProject();
  const ctx = { tenantId: tenant.id, userId: (await createTestUser(tenant.id, { role: "admin" })).id, role: "admin" as const };
  const { id: supplierId } = await subcontractorsService.createSubcontractor(ctx, {
    kind: "company",
    legalName: "Piedra de Liébana S.L.",
    taxId: "B39654322",
    address: "Barrio La Serna 7",
    postalCode: "39570",
    city: "Potes",
    suppliesOnly: true,
  });
  const form = await purchasingService.getPurchaseForm(ctx, project.id);
  const lineageId = form.chapters.find((c) => c.code === "06")!.lines[0]!.lineageId;
  const { orderId } = await purchasingService.createPurchase(ctx, project.id, { kind: "material", subcontractorId: supplierId, description: "Piedra", lines: [{ lineageId, amountCents: 1_000 }] });
  return { tenant, project, supplierId, lineageId, orderId };
}

describe("/api/v1 purchase document reviews", () => {
  it("queues an uploaded PDF, shows its review on the order, and asks again or marks it as seen", async () => {
    const { tenant, orderId } = await setup();
    const { token } = await staffToken(tenant.id, "manager");
    const form = new FormData();
    form.set("title", "Contrato");
    form.set("file", new File(["%PDF-1.7 contrato"], "contrato.pdf", { type: "application/pdf" }));
    expect((await addDocument(apiRequest(token, { method: "POST", body: form }), routeParams({ orderId }))).status).toBe(201);
    const [check] = (await (await getOrder(apiRequest(token), routeParams({ orderId }))).json()).checks;
    expect(check).toMatchObject({ subject: "order_document", status: "pending", label: "Contrato · v1" });

    const early = await dismiss(apiRequest(token, { method: "POST" }), routeParams({ checkId: check.id }));
    expect(early.status).toBe(409);
    expect(await early.json()).toEqual({ error: "invalid_state" });
    await db.update(purchaseDocumentChecks).set({ status: "done" }).where(eq(purchaseDocumentChecks.id, check.id));
    expect(await (await dismiss(apiRequest(token, { method: "POST" }), routeParams({ checkId: check.id }))).json()).toEqual({ checkId: check.id });
    expect(await (await recheck(apiRequest(token, { method: "POST" }), routeParams({ checkId: check.id }))).json()).toEqual({ checkId: check.id });
  });

  it("reviews a quote request's files: queued on each upload, shown on its GET with the offer's warnings, answered by Administración", async () => {
    const { tenant, project, supplierId, lineageId } = await setup();
    const { token: office } = await staffToken(tenant.id, "administration");
    const { token: viewer } = await staffToken(tenant.id, "viewer");
    const multipart = (data: Record<string, unknown>, parts: File[]) => {
      const form = new FormData();
      form.set("data", JSON.stringify(data));
      for (const part of parts) form.append("files", part);
      return form;
    };
    const pdf = (name: string) => new File([`%PDF-1.4 ${name}`], name, { type: "application/pdf" });
    const created = await createQuote(
      apiRequest(office, {
        method: "POST",
        body: multipart(
          { subcontractorId: supplierId, kind: "material", subjectCode: "PIE", subject: "Piedra", requestedOn: "2026-11-02", saveIncomplete: true },
          [pdf("solicitud.pdf")],
        ),
      }),
      routeParams({ id: project.id }),
    );
    expect(created.status).toBe(201);
    const { quoteId } = await created.json();
    await addQuoteFiles(apiRequest(office, { method: "POST", body: multipart({}, [pdf("planos.pdf")]) }), routeParams({ quoteId }));
    const offer = await registerOffer(
      apiRequest(office, { method: "POST", body: multipart({ receivedOn: "2026-11-10", lines: [{ lineageId, amountCents: 1_000 }] }, [pdf("oferta.pdf")]) }),
      routeParams({ quoteId }),
    );
    const { offerId, code } = await offer.json();

    const read = async () => (await getQuote(apiRequest(viewer), routeParams({ quoteId }))).json();
    expect((await read()).checks.map((c: { label: string; subject: string }) => [c.label, c.subject]).sort()).toEqual([
      [`${code} · oferta.pdf`, "quote_file"],
      ["planos.pdf", "quote_file"],
      ["solicitud.pdf", "quote_file"],
    ]);
    const [offerCheck] = await db.select().from(purchaseDocumentChecks).where(eq(purchaseDocumentChecks.label, `${code} · oferta.pdf`));
    await db
      .update(purchaseDocumentChecks)
      .set({ status: "done", findings: [{ kind: "amount_mismatch", detail: { es: "a", en: "a" } }] })
      .where(eq(purchaseDocumentChecks.id, offerCheck!.id));
    expect((await read()).offers).toMatchObject([{ id: offerId, warnings: 1 }]);

    expect((await dismiss(apiRequest(viewer, { method: "POST" }), routeParams({ checkId: offerCheck!.id }))).status).toBe(403);
    expect(await (await dismiss(apiRequest(office, { method: "POST" }), routeParams({ checkId: offerCheck!.id }))).json()).toEqual({ checkId: offerCheck!.id });
    expect((await read()).offers).toMatchObject([{ id: offerId, warnings: 0 }]);
    expect(await (await recheck(apiRequest(office, { method: "POST" }), routeParams({ checkId: offerCheck!.id }))).json()).toEqual({ checkId: offerCheck!.id });
  });

  it("needs a token, lets viewers only read, and keeps tenants apart", async () => {
    const { tenant, orderId } = await setup();
    const { token } = await staffToken(tenant.id, "manager");
    const form = new FormData();
    form.set("title", "Contrato");
    form.set("file", new File(["%PDF-1.7 c"], "c.pdf", { type: "application/pdf" }));
    await addDocument(apiRequest(token, { method: "POST", body: form }), routeParams({ orderId }));
    const [check] = await db.select().from(purchaseDocumentChecks);
    await db.update(purchaseDocumentChecks).set({ status: "done" });
    expect((await recheck(apiRequest(null, { method: "POST" }), routeParams({ checkId: check!.id }))).status).toBe(401);
    const { token: viewer } = await staffToken(tenant.id, "viewer");
    expect((await dismiss(apiRequest(viewer, { method: "POST" }), routeParams({ checkId: check!.id }))).status).toBe(403);
    const other = await seededObraProject();
    const { token: stranger } = await staffToken(other.tenant.id, "admin");
    expect((await recheck(apiRequest(stranger, { method: "POST" }), routeParams({ checkId: check!.id }))).status).toBe(404);
  });
});
