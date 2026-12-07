import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db, eq, purchaseDocumentChecks } from "@repo/db";
import { purchasingService, subcontractorsService } from "@repo/core";
import { files } from "@repo/core/testing";
import { seedObra } from "@repo/core/seed";
import { signInAs } from "../../test/session";
import { dismissCheckAction, recheckDocumentAction } from "./purchase-checks";
import { addQuoteFilesAction, createQuoteAction, getQuote, registerOfferAction } from "./supplier-quotes";

// CV-05: every upload of a quote request's folder is queued for the AI's review as it answers (the review itself is
// covered in packages/core, Claude mocked), and its warnings are answered with «Visto» / «Revisar de nuevo».

vi.mock("@repo/core/storage", () => import("@repo/core/testing"));
vi.mock("@repo/auth/context", async () => (await import("../../test/session")).sessionMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: "admin" | "administration" | "viewer") => ({
    tenantId: tenant.id,
    userId: (await createTestUser(tenant.id, { role: r })).id,
    role: r,
  });
  const admin = await role("admin");
  const office = await role("administration");
  const viewer = await role("viewer");
  const project = await createTestProject(tenant.id);
  await seedObra(admin, project.id);
  const { id: supplierId } = await subcontractorsService.createSubcontractor(admin, {
    kind: "company",
    legalName: "Perfiles Norte S.L.",
    taxId: "B39654322",
    address: "Barrio La Serna 7",
    postalCode: "39570",
    city: "Potes",
  });
  const form = await purchasingService.getPurchaseForm(admin, project.id);
  const lineageId = form.chapters.find((c) => c.code === "06")!.lines[0]!.lineageId;
  return { office, viewer, project, supplierId, lineageId };
}

const formData = (data: Record<string, unknown>, parts: File[] = []) => {
  const form = new FormData();
  form.set("data", JSON.stringify(data));
  for (const part of parts) form.append("files", part);
  return form;
};
const pdf = (name = "oferta.pdf") => new File([`%PDF-1.4 ${name}`], name, { type: "application/pdf" });
const eml = () => new File(["From: a@example.com\r\n\r\nHola"], "correo.eml", { type: "message/rfc822" });

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

describe("the AI's review of a quote request's files, through the actions", () => {
  it("queues the files of a new request, of files added and of a new offer", async () => {
    const s = await setup();
    signInAs(s.office);
    const created = await createQuoteAction(
      s.project.id,
      formData({ subcontractorId: s.supplierId, kind: "subcontract", subjectCode: "EST", subject: "Estructura", requestedOn: "2026-11-02" }, [
        pdf("solicitud.pdf"),
        eml(),
      ]),
    );
    const quoteId = created!.quoteId!;
    const labels = async () => (await getQuote(quoteId))!.quote.checks.map((c) => [c.label, c.status]).sort();
    expect(await labels()).toEqual([
      ["correo.eml", "pending"],
      ["solicitud.pdf", "pending"],
    ]);

    expect(await addQuoteFilesAction(quoteId, formData({}, [pdf("planos.pdf")]))).toEqual({ success: true });
    const offer = await registerOfferAction(quoteId, formData({ receivedOn: "2026-11-10", lines: [{ lineageId: s.lineageId, amountCents: 76_000 }] }, [pdf()]));
    expect(await labels()).toEqual(
      [
        ["correo.eml", "pending"],
        [`${offer!.code} · oferta.pdf`, "pending"],
        ["planos.pdf", "pending"],
        ["solicitud.pdf", "pending"],
      ].sort(),
    );
  });

  it("lets Administración mark warnings as seen or ask again; viewers only read", async () => {
    const s = await setup();
    signInAs(s.office);
    const created = await createQuoteAction(
      s.project.id,
      formData({ subcontractorId: s.supplierId, kind: "subcontract", subjectCode: "EST", subject: "Estructura", requestedOn: "2026-11-02", saveIncomplete: true }, [pdf()]),
    );
    const [check] = (await getQuote(created!.quoteId!))!.quote.checks;
    expect(await dismissCheckAction(check!.id)).toEqual({ error: "invalid_state" });
    await db
      .update(purchaseDocumentChecks)
      .set({ status: "done", findings: [{ kind: "supplier_mismatch", detail: { es: "Otro CIF", en: "Another tax id" } }] })
      .where(eq(purchaseDocumentChecks.id, check!.id));
    expect(await dismissCheckAction(check!.id)).toEqual({ success: true });
    expect((await getQuote(created!.quoteId!))!.quote.checks[0]).toMatchObject({ dismissedAt: expect.any(String) });
    expect(await recheckDocumentAction(check!.id)).toEqual({ success: true });
    expect((await getQuote(created!.quoteId!))!.quote.checks[0]).toMatchObject({ status: "pending", findings: [], dismissedAt: null });

    signInAs(s.viewer);
    expect(await recheckDocumentAction(check!.id)).toEqual({ error: "forbidden" });
    expect(await dismissCheckAction(check!.id)).toEqual({ error: "forbidden" });
  });
});
