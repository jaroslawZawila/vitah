import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { purchaseInvoicesService, purchasingService, subcontractorsService } from "@repo/core";
import { seedObra } from "@repo/core/seed";
import { signInAs } from "../../test/session";
import {
  approveOfferAction,
  cancelOfferAction,
  createQuoteAction,
  getApprovedOffers,
  getProjectOffers,
  getQuote,
  getQuotes,
  registerOfferAction,
} from "./supplier-quotes";
import {
  createRemittanceAction,
  getBankAccounts,
  getRemittances,
  reviewInvoiceAction,
  setBankAccountAction,
  verifyBankAccountAction,
} from "./remittances";
import {
  addContractFileAction,
  confirmSignedAction,
  generateContractAction,
  getContract,
  getContracts,
} from "./contracts";
import { getInvoiceableHitos } from "./sales";
import { getInvoice } from "./purchase-invoices";

// The services are covered in packages/core; these tests cover the adapters for the Administración role's features:
// session → core → `{ error }` / revalidation, and what each tells the screens the caller may do.

vi.mock("@repo/core/storage", () => import("@repo/core/testing"));
vi.mock("@repo/auth/context", async () => (await import("../../test/session")).sessionMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const { revalidatePath } = await import("next/cache");

async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: "admin" | "manager" | "administration" | "viewer") => ({
    tenantId: tenant.id,
    userId: (await createTestUser(tenant.id, { role: r })).id,
    role: r,
  });
  const admin = await role("admin");
  const office = await role("administration");
  const tech = await role("manager");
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
  return { admin, office, tech, viewer, project, supplierId, lineageId };
}

const formData = (data: Record<string, unknown>, files: File[] = []) => {
  const form = new FormData();
  form.set("data", JSON.stringify(data));
  for (const file of files) form.append("files", file);
  return form;
};

beforeEach(async () => {
  await resetDatabase();
  vi.mocked(revalidatePath).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

describe("quote and offer actions", () => {
  it("let Administración ask and register, and only the técnico approve", async () => {
    const s = await setup();
    signInAs(s.office);
    const quote = {
      subcontractorId: s.supplierId,
      kind: "subcontract",
      subjectCode: "EST",
      subject: "Estructura",
      requestedOn: "2026-11-02",
    };
    expect(await createQuoteAction(s.project.id, formData(quote))).toEqual({
      error: "missing_documents",
    });
    const created = await createQuoteAction(
      s.project.id,
      formData({
        ...quote,
        saveIncomplete: true,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    expect(created).toEqual({ success: true, quoteId: expect.any(String) });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard", "layout");
    expect(await getQuotes(s.project.id)).toMatchObject({
      canRegister: true,
      list: { quotes: [{ id: created!.quoteId }] },
    });
    const offer = await registerOfferAction(
      created!.quoteId!,
      formData({
        receivedOn: "2026-11-10",
        lines: [{ lineageId: s.lineageId, amountCents: 1_000 }],
      }),
    );
    expect(offer).toEqual({ success: true, code: "EST-PRV001-001" });
    const { quote: detail, canApprove } = (await getQuote(created!.quoteId!))!;
    expect(canApprove).toBe(false);
    const offerId = detail.offers[0]!.id;
    expect(await approveOfferAction(offerId)).toEqual({ error: "forbidden" });

    signInAs(s.tech);
    expect((await getProjectOffers(s.project.id))!.canApprove).toBe(true);
    expect(await approveOfferAction(offerId)).toEqual({
      success: true,
      offerId,
      orderId: expect.any(String),
      number: expect.any(Number),
    });
    // Managers may do all Administración does too (CV-01); viewers only read.
    expect((await getQuotes(s.project.id))!.canRegister).toBe(true);
    expect(await createQuoteAction(s.project.id, formData({ ...quote, saveIncomplete: true }))).toEqual({
      success: true,
      quoteId: expect.any(String),
    });
    signInAs(s.viewer);
    expect((await getQuotes(s.project.id))!.canRegister).toBe(false);
    expect(await createQuoteAction(s.project.id, formData({ ...quote, saveIncomplete: true }))).toEqual({
      error: "forbidden",
    });

    signInAs(s.office);
    expect((await getApprovedOffers())!.offers).toHaveLength(1);
    expect(await cancelOfferAction(offerId)).toEqual({
      error: "invalid_state",
    });
  });
});

describe("bank account, review and remittance actions", () => {
  it("record a verified account, approve the invoice and prepare its remittance", async () => {
    const s = await setup();
    const { orderId } = await purchasingService.createPurchase(s.admin, s.project.id, {
      kind: "subcontract",
      subcontractorId: s.supplierId,
      description: "Estructura",
      status: "contracted",
      orderedOn: "2026-11-01",
      lines: [{ lineageId: s.lineageId, amountCents: 100_000 }],
    });
    const { invoiceId } = await purchaseInvoicesService.createInvoice(s.admin, orderId, {
      number: "F-1",
      issuedOn: "2026-11-10",
      baseCents: 50_000,
    });

    signInAs(s.viewer);
    expect((await getInvoice(invoiceId))!.canManage).toBe(false);
    expect(
      await setBankAccountAction(s.supplierId, {
        iban: "ES9121000418450200051332",
        holder: "X",
      }),
    ).toEqual({ error: "forbidden" });

    signInAs(s.office);
    expect((await getInvoice(invoiceId))!.canManage).toBe(true);
    expect(
      await setBankAccountAction(s.supplierId, {
        iban: "ES9121000418450200051332",
        holder: "Perfiles Norte S.L.",
      }),
    ).toEqual({ success: true });
    const accounts = (await getBankAccounts(s.supplierId))!;
    expect(accounts.canWrite).toBe(true);
    expect(
      await verifyBankAccountAction(accounts.accounts[0]!.id, {
        note: "Llamada",
      }),
    ).toEqual({ success: true });
    expect(await reviewInvoiceAction(invoiceId, { decision: "approve" })).toEqual({ success: true });
    const made = await createRemittanceAction({
      invoiceIds: [invoiceId],
      requestedOn: "2026-12-02",
      debtorName: "Empresa",
      debtorIban: "ES9121000418450200051332",
    });
    expect(made).toEqual({
      success: true,
      remittanceId: expect.any(String),
      number: 1,
    });
    expect((await getRemittances())!.remittances).toHaveLength(1);
  });

  it("let a manager keep accounts and prepare remittances too, as an admin (CV-01)", async () => {
    const s = await setup();
    signInAs(s.tech);
    expect(
      await setBankAccountAction(s.supplierId, {
        iban: "ES9121000418450200051332",
        holder: "Perfiles Norte S.L.",
      }),
    ).toEqual({ success: true });
    const accounts = (await getBankAccounts(s.supplierId))!;
    expect(accounts.canWrite).toBe(true);
    expect(await verifyBankAccountAction(accounts.accounts[0]!.id, { note: "Llamada" })).toEqual({ success: true });
    expect((await getRemittances())!.canWrite).toBe(true);
  });
});

describe("contract and sales actions", () => {
  it("generate a contract for Administración, keep its signed copy and confirm it; list the hitos to invoice", async () => {
    const s = await setup();
    signInAs(s.viewer);
    expect(await generateContractAction(s.project.id)).toEqual({
      error: "forbidden",
    });
    expect((await getContracts())!.canWrite).toBe(false);
    signInAs(s.tech);
    expect((await getContracts())!.canWrite).toBe(true);

    signInAs(s.office);
    const made = await generateContractAction(s.project.id);
    expect(made).toEqual({ success: true, contractId: expect.any(String) });
    const form = new FormData();
    form.set("kind", "signed");
    form.set(
      "file",
      new File(["%PDF-1.4 firmado"], "firmado.pdf", {
        type: "application/pdf",
      }),
    );
    expect(await addContractFileAction(made!.contractId!, form)).toEqual({
      success: true,
    });
    expect(
      await confirmSignedAction(made!.contractId!, {
        companySigned: true,
        clientSigned: true,
      }),
    ).toEqual({ success: true });
    expect((await getContract(made!.contractId!))!.contract.status).toBe("signed");
    expect(await getInvoiceableHitos()).toMatchObject({
      hitos: expect.any(Array),
    });
  });
});
