import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { db, eq, purchaseInvoices, purchaseOrderEvents, purchasePayments } from "@repo/db";
import {
  budgetService,
  invoiceExtractionService,
  purchaseInvoicesService,
  purchasingService,
  remittancesService as svc,
  subcontractorsService,
  type Ctx,
} from "../src";
import { structuredCall } from "../src/budget-ai/claude";
import { isValidIban, maskIban } from "../src/contract";
import { remittanceXml } from "../src/remittances";
import { framerDraft } from "./budget-fixture";

vi.mock("../src/storage", () => import("../src/testing"));
vi.mock("../src/budget-ai/claude", async (importActual) => ({
  ...(await importActual<typeof import("../src/budget-ai/claude")>()),
  structuredCall: vi.fn(),
}));
const claude = vi.mocked(structuredCall);

const IBAN = "ES9121000418450200051332";
const OTHER_IBAN = "ES7921000813610123456789";
const pdf = (text = "%PDF-1.7 factura") => new File([text], "factura.pdf", { type: "application/pdf" });

/** An obra with an accepted budget, a supplier and a placed subcontract of 1.000 €, its invoice of 490 € (+ VAT). */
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
  const { revisionId } = await framerDraft(admin, project.id, ["01"]);
  await budgetService.acceptRevision(admin, project.id, revisionId, {}, { unissued: true });
  const { id: supplierId } = await subcontractorsService.createSubcontractor(admin, {
    kind: "company",
    legalName: "Hormigones Sierra S.A.",
    taxId: "B39123450",
    address: "Polígono Las Eras 7",
    postalCode: "28400",
    city: "Collado Villalba",
  });
  const form = await purchasingService.getPurchaseForm(admin, project.id);
  const lineageId = form.chapters[0]!.lines[0]!.lineageId;
  const { orderId } = await purchasingService.createPurchase(admin, project.id, {
    kind: "subcontract",
    subcontractorId: supplierId,
    description: "Cimentación",
    status: "contracted",
    orderedOn: "2026-10-01",
    lines: [{ lineageId, amountCents: 100_000 }],
  });
  const { invoiceId } = await purchaseInvoicesService.createInvoice(office, orderId, {
    number: "F-0045",
    issuedOn: "2026-11-10",
    baseCents: 49_000,
  });
  return {
    tenant,
    admin,
    office,
    tech,
    viewer,
    project,
    supplierId,
    orderId,
    invoiceId,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** The supplier's account, verified; the invoice approved. */
async function ready(s: Setup) {
  const { accountId } = await svc.setBankAccount(s.office, s.supplierId, {
    iban: IBAN,
    holder: "Hormigones Sierra S.A.",
  });
  await svc.verifyBankAccount(s.office, accountId, {
    note: "Llamada al teléfono de la ficha",
  });
  await svc.reviewInvoice(s.office, s.invoiceId, { decision: "approve" });
  return accountId;
}

const remittance = (s: Setup, overrides: Record<string, unknown> = {}) => ({
  invoiceIds: [s.invoiceId],
  requestedOn: "2026-12-02",
  debtorName: "Constructora Ejemplo S.L.",
  debtorIban: OTHER_IBAN,
  ...overrides,
});

beforeEach(async () => {
  await resetDatabase();
  claude.mockReset();
  // A fixed today, so the execution days above (2026-12-02) stay ahead of it.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-28T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

describe("IBANs", () => {
  it("are checked by their check digits and masked for who doesn't manage payments", () => {
    expect(isValidIban("ES91 2100 0418 4502 0005 1332")).toBe(true);
    expect(isValidIban("ES9121000418450200051333")).toBe(false);
    expect(isValidIban("not an iban")).toBe(false);
    expect(maskIban(IBAN)).toBe("ES•• •••• 1332");
  });
});

describe("supplier bank accounts", () => {
  it("take a new account unverified, superseding the one before; the IBAN is whole only for Administración", async () => {
    const s = await setup();
    const first = await svc.setBankAccount(s.office, s.supplierId, {
      iban: "es91 2100 0418 4502 0005 1332",
      holder: "Hormigones Sierra S.A.",
    });
    await svc.verifyBankAccount(s.office, first.accountId, {
      note: "Certificado del banco",
    });
    await svc.setBankAccount(s.office, s.supplierId, {
      iban: OTHER_IBAN,
      holder: "Hormigones Sierra S.A.",
    });
    const { accounts } = await svc.listBankAccounts(s.office, s.supplierId);
    expect(accounts.map((a) => [a.iban, !!a.verifiedAt, !!a.supersededAt])).toEqual([
      [OTHER_IBAN, false, false],
      [IBAN, true, true],
    ]);
    expect((await svc.listBankAccounts(s.viewer, s.supplierId)).accounts[0]!.iban).toBe(maskIban(OTHER_IBAN));
  });

  it("refuse an IBAN with wrong check digits, and are not a viewer's to change and verify", async () => {
    const s = await setup();
    await expect(
      svc.setBankAccount(s.office, s.supplierId, {
        iban: "ES9121000418450200051333",
        holder: "X",
      }),
    ).rejects.toMatchObject({ code: "invalid_iban", status: 400 });
    await expect(svc.setBankAccount(s.viewer, s.supplierId, { iban: IBAN, holder: "X" })).rejects.toMatchObject({
      status: 403,
    });
    const { accountId } = await svc.setBankAccount(s.office, s.supplierId, {
      iban: IBAN,
      holder: "X",
    });
    await expect(svc.verifyBankAccount(s.viewer, accountId, { note: "x" })).rejects.toMatchObject({ status: 403 });
    await svc.verifyBankAccount(s.office, accountId, { note: "Llamada" });
    await expect(svc.verifyBankAccount(s.office, accountId, { note: "otra vez" })).rejects.toMatchObject({
      code: "invalid_state",
    });
  });

  it("keep one account when the same one is saved again, however it is written (CV-04)", async () => {
    const s = await setup();
    const holder = "Hormigones Sierra S.A.";
    const first = await svc.setBankAccount(s.office, s.supplierId, { iban: IBAN, holder });
    expect(await svc.setBankAccount(s.office, s.supplierId, { iban: "es91 2100 0418 4502 0005 1332", holder })).toEqual(
      first,
    );
    // Sent twice at once (a double click): one account.
    const both = await Promise.all([
      svc.setBankAccount(s.office, s.supplierId, { iban: OTHER_IBAN, holder }),
      svc.setBankAccount(s.office, s.supplierId, { iban: OTHER_IBAN, holder }),
    ]);
    expect(both[0]).toEqual(both[1]);
    // Another holder is another account.
    await svc.setBankAccount(s.office, s.supplierId, { iban: OTHER_IBAN, holder: "Otra S.L." });
    const { accounts } = await svc.listBankAccounts(s.office, s.supplierId);
    expect(accounts.map((a) => [a.iban, a.holder, !!a.supersededAt])).toEqual([
      [OTHER_IBAN, "Otra S.L.", false],
      [OTHER_IBAN, holder, true],
      [IBAN, holder, true],
    ]);
  });

  it("are a manager's to change and verify too, as an admin's, and show them the IBAN whole (CV-01)", async () => {
    const s = await setup();
    const { accountId } = await svc.setBankAccount(s.tech, s.supplierId, { iban: IBAN, holder: "X" });
    await svc.verifyBankAccount(s.tech, accountId, { note: "Llamada" });
    expect((await svc.listBankAccounts(s.tech, s.supplierId)).accounts[0]).toMatchObject({
      iban: IBAN,
      verifiedAt: expect.any(String),
    });
  });

  it("are the tenant's own", async () => {
    const s = await setup();
    const other = await setup();
    await expect(
      svc.setBankAccount(other.office, s.supplierId, {
        iban: IBAN,
        holder: "X",
      }),
    ).rejects.toMatchObject({ status: 404 });
    const { accountId } = await svc.setBankAccount(s.office, s.supplierId, {
      iban: IBAN,
      holder: "X",
    });
    await expect(svc.verifyBankAccount(other.office, accountId, { note: "x" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("an invoice's review", () => {
  it("is apart from its payment: approved, with an incident (and why), or back to review", async () => {
    const s = await setup();
    expect((await purchaseInvoicesService.getInvoice(s.office, s.invoiceId)).approvalStatus).toBe("pending_review");
    await expect(svc.reviewInvoice(s.office, s.invoiceId, { decision: "incident" })).rejects.toMatchObject({
      code: "missing_fields",
    });
    await svc.reviewInvoice(s.office, s.invoiceId, {
      decision: "incident",
      note: "Falta material",
    });
    expect((await purchaseInvoicesService.getInvoice(s.office, s.invoiceId)).approvalStatus).toBe("incident");
    await svc.reviewInvoice(s.tech, s.invoiceId, { decision: "approve" });
    expect((await purchaseInvoicesService.getInvoice(s.office, s.invoiceId)).approvalStatus).toBe("approved");
    await expect(svc.reviewInvoice(s.viewer, s.invoiceId, { decision: "reopen" })).rejects.toMatchObject({
      status: 403,
    });
    const other = await setup();
    await expect(svc.reviewInvoice(other.office, s.invoiceId, { decision: "approve" })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("an invoice's review, sent again", () => {
  it("is logged once: the same decision and note change nothing (CV-04)", async () => {
    const s = await setup();
    const reviews = async () =>
      (await db.select().from(purchaseOrderEvents).where(eq(purchaseOrderEvents.orderId, s.orderId))).filter(
        (e) => e.action === "invoice_reviewed",
      );
    const first = await svc.reviewInvoice(s.office, s.invoiceId, { decision: "approve" });
    expect(await svc.reviewInvoice(s.office, s.invoiceId, { decision: "approve" })).toEqual(first);
    expect(await reviews()).toHaveLength(1);
    await svc.reviewInvoice(s.office, s.invoiceId, { decision: "incident", note: "Falta material" });
    await svc.reviewInvoice(s.office, s.invoiceId, { decision: "incident", note: "Falta material" });
    // Another note is another review.
    await svc.reviewInvoice(s.office, s.invoiceId, { decision: "incident", note: "Falta el albarán" });
    expect(await reviews()).toHaveLength(3);
    // Approved after an incident (no note: the incident's goes), then sent again: one more review only.
    await svc.reviewInvoice(s.office, s.invoiceId, { decision: "approve" });
    await svc.reviewInvoice(s.office, s.invoiceId, { decision: "approve" });
    expect(await reviews()).toHaveLength(4);
    const [row] = await db.select().from(purchaseInvoices).where(eq(purchaseInvoices.id, s.invoiceId));
    expect(row).toMatchObject({ approvalStatus: "approved", approvalNote: null });
  });
});

describe("remittances", () => {
  it("say why an invoice can't go in: not approved, no account, account not verified", async () => {
    const s = await setup();
    const blocked = async () =>
      (await svc.getRemittanceForm(s.office)).invoices.find((i) => i.invoiceId === s.invoiceId)!.blocked;
    expect(await blocked()).toBe("not_approved");
    await svc.reviewInvoice(s.office, s.invoiceId, { decision: "approve" });
    expect(await blocked()).toBe("no_account");
    const { accountId } = await svc.setBankAccount(s.office, s.supplierId, {
      iban: IBAN,
      holder: "Hormigones Sierra S.A.",
    });
    expect(await blocked()).toBe("account_unverified");
    await expect(svc.createRemittance(s.office, remittance(s))).rejects.toMatchObject({ code: "account_unverified" });
    await svc.verifyBankAccount(s.office, accountId, { note: "Llamada" });
    expect(await blocked()).toBeNull();
  });

  it("prepare the SEPA file for what each invoice owes, paying nothing; an invoice goes in one pending transfer at most", async () => {
    const s = await setup();
    await ready(s);
    const owed = (await svc.getRemittanceForm(s.office)).invoices[0]!.owedCents;
    const { remittanceId, number } = await svc.createRemittance(s.office, remittance(s));
    expect(number).toBe(1);
    const detail = await svc.getRemittance(s.office, remittanceId);
    expect(detail).toMatchObject({
      lines: 1,
      pending: 1,
      amountCents: owed,
      debtorIban: OTHER_IBAN,
    });
    expect(detail.transfers[0]).toMatchObject({
      iban: IBAN,
      status: "pending",
      amountCents: owed,
    });
    // Nothing is paid by preparing it.
    expect(await db.select().from(purchasePayments).where(eq(purchasePayments.invoiceId, s.invoiceId))).toEqual([]);
    expect((await svc.getRemittanceForm(s.office)).invoices[0]!.blocked).toBe("in_remittance");
    await expect(svc.createRemittance(s.office, remittance(s))).rejects.toMatchObject({ code: "in_remittance" });
    const xml = await svc.openRemittanceFile(s.office, remittanceId);
    const text = await new Response(xml.body).text();
    expect(text).toContain("pain.001.001.03");
    expect(text).toContain(`<IBAN>${IBAN}</IBAN>`);
    expect(text).toContain(`<InstdAmt Ccy="EUR">${(owed / 100).toFixed(2)}</InstdAmt>`);
  });

  it("are not a viewer's to prepare, and the XML is not for viewers", async () => {
    const s = await setup();
    await ready(s);
    await expect(svc.createRemittance(s.viewer, remittance(s))).rejects.toMatchObject({ status: 403 });
    const { remittanceId } = await svc.createRemittance(s.office, remittance(s));
    await expect(svc.openRemittanceFile(s.viewer, remittanceId)).rejects.toMatchObject({ status: 403 });
    expect((await svc.getRemittance(s.viewer, remittanceId)).transfers[0]!.iban).toBe(maskIban(IBAN));
    const other = await setup();
    await expect(svc.getRemittance(other.office, remittanceId)).rejects.toMatchObject({ status: 404 });
  });

  it("are a manager's to prepare, download and resolve too, as an admin's (CV-01)", async () => {
    const s = await setup();
    await ready(s);
    const { remittanceId } = await svc.createRemittance(s.tech, remittance(s));
    const detail = await svc.getRemittance(s.tech, remittanceId);
    expect(detail.transfers[0]!.iban).toBe(IBAN);
    const xml = await svc.openRemittanceFile(s.tech, remittanceId);
    expect(await new Response(xml.body).text()).toContain(`<IBAN>${IBAN}</IBAN>`);
    await svc.resolveTransfer(s.tech, detail.transfers[0]!.id, { result: "rejected", note: "Cuenta cerrada" });
    expect((await svc.getRemittance(s.tech, remittanceId)).transfers[0]!.status).toBe("rejected");
  });

  it("record the payment once the bank executed a transfer, once only; a rejected one leaves the invoice owing", async () => {
    const s = await setup();
    await ready(s);
    const { remittanceId } = await svc.createRemittance(s.office, remittance(s));
    const [line] = (await svc.getRemittance(s.office, remittanceId)).transfers;
    await svc.resolveTransfer(s.office, line!.id, {
      result: "executed",
      paidOn: "2026-11-20",
      file: pdf("%PDF-justificante"),
    });
    const payments = await db.select().from(purchasePayments).where(eq(purchasePayments.invoiceId, s.invoiceId));
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      amountCents: line!.amountCents,
      method: "transfer",
      paidOn: "2026-11-20",
    });
    await expect(svc.resolveTransfer(s.office, line!.id, { result: "executed" })).rejects.toMatchObject({
      code: "invalid_state",
    });
    expect((await svc.getRemittance(s.office, remittanceId)).transfers[0]).toMatchObject({
      status: "executed",
      paymentId: payments[0]!.id,
    });

    const t = await setup();
    await ready(t);
    const second = await svc.createRemittance(t.office, remittance(t));
    const [rejected] = (await svc.getRemittance(t.office, second.remittanceId)).transfers;
    await svc.resolveTransfer(t.office, rejected!.id, {
      result: "rejected",
      note: "Cuenta cerrada",
    });
    expect(await db.select().from(purchasePayments).where(eq(purchasePayments.invoiceId, t.invoiceId))).toEqual([]);
    // Rejected, it can go into another remittance.
    expect((await svc.getRemittanceForm(t.office)).invoices[0]!.blocked).toBeNull();
  });

  it("resolve a transfer once when two people answer it at the same time", async () => {
    const s = await setup();
    await ready(s);
    const { remittanceId } = await svc.createRemittance(s.office, remittance(s));
    const [line] = (await svc.getRemittance(s.office, remittanceId)).transfers;
    const outcomes = await Promise.allSettled([
      svc.resolveTransfer(s.office, line!.id, { result: "executed", paidOn: "2026-11-20" }),
      svc.resolveTransfer(s.admin, line!.id, { result: "rejected", note: "Cuenta cerrada" }),
    ]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const after = (await svc.getRemittance(s.office, remittanceId)).transfers[0]!;
    const payments = await db.select().from(purchasePayments).where(eq(purchasePayments.invoiceId, s.invoiceId));
    // Executed with its payment, or rejected with none: never both.
    expect(payments).toHaveLength(after.status === "executed" ? 1 : 0);
  });

  it("send an edited invoice back to review, and never pay one no longer approved", async () => {
    const s = await setup();
    await ready(s);
    const { remittanceId } = await svc.createRemittance(s.office, remittance(s));
    // Its approval can't be taken back while it waits in the remittance.
    await expect(
      svc.reviewInvoice(s.office, s.invoiceId, { decision: "incident", note: "Importe" }),
    ).rejects.toMatchObject({ code: "in_remittance" });
    await purchaseInvoicesService.updateInvoice(s.office, s.invoiceId, { baseCents: 80_000 });
    expect((await purchaseInvoicesService.getInvoice(s.office, s.invoiceId)).approvalStatus).toBe("pending_review");
    const [line] = (await svc.getRemittance(s.office, remittanceId)).transfers;
    await expect(svc.resolveTransfer(s.office, line!.id, { result: "executed" })).rejects.toMatchObject({
      code: "not_approved",
    });
    expect(await db.select().from(purchasePayments).where(eq(purchasePayments.invoiceId, s.invoiceId))).toEqual([]);
  });

  it("refuse an execution day already past, and give each transfer its own id in the file", async () => {
    const s = await setup();
    await ready(s);
    await expect(svc.createRemittance(s.office, remittance(s, { requestedOn: "2020-01-01" }))).rejects.toMatchObject({
      code: "invalid_date",
    });
    const { remittanceId } = await svc.createRemittance(s.office, remittance(s));
    const text = await new Response((await svc.openRemittanceFile(s.office, remittanceId)).body).text();
    expect(text).toMatch(/<EndToEndId>REM-\d{4}-001-001<\/EndToEndId>/);
  });

  it("answer 404 before checking the fields for an account or a transfer that isn't there", async () => {
    const s = await setup();
    await expect(svc.verifyBankAccount(s.office, "nope", {})).rejects.toMatchObject({ status: 404 });
    await expect(svc.resolveTransfer(s.office, "nope", { result: "bogus" })).rejects.toMatchObject({ status: 404 });
  });

  it("write each transfer in SEPA's characters and the total in the header", () => {
    const xml = remittanceXml({
      messageId: "REM-2026-001",
      createdAt: new Date("2026-11-28T10:00:00Z"),
      requestedOn: "2026-12-02",
      debtorName: "Construcción Ñandú & Hijos",
      debtorIban: OTHER_IBAN,
      transfers: [
        {
          endToEndId: "REM-2026-001-F1",
          amountCents: 12_345,
          creditorName: "Señor <Pérez>",
          iban: IBAN,
          concept: "Fra. 1 · VTH-26-001",
        },
        {
          endToEndId: "REM-2026-001-F2",
          amountCents: 100,
          creditorName: "B",
          iban: IBAN,
          concept: "Fra. 2",
        },
      ],
    });
    expect(xml).toContain("<NbOfTxs>2</NbOfTxs>");
    expect(xml).toContain("<CtrlSum>124.45</CtrlSum>");
    expect(xml).toContain("<Nm>Construccion Nandu Hijos</Nm>");
    expect(xml).toContain("<Nm>Senor Perez</Nm>");
    expect(xml).not.toContain("<Pérez>");
  });
});

describe("reading an invoice's PDF", () => {
  it("proposes what Claude read, for a person to check, and saves nothing", async () => {
    const s = await setup();
    claude.mockResolvedValueOnce({
      number: " F-0099 ",
      issuedOn: "2026-11-24",
      dueOn: "24/12/2026",
      baseCents: 22_800_00,
      vatPct: 21,
      reverseCharge: false,
      totalCents: 27_588_00,
      supplierTaxId: "b-39.123.450",
    });
    const proposal = await invoiceExtractionService.readInvoicePdf(s.office, s.orderId, pdf());
    expect(proposal).toEqual({
      number: "F-0099",
      issuedOn: "2026-11-24",
      // Not a day as the form takes it: left empty.
      dueOn: null,
      baseCents: 22_800_00,
      vatKind: "vat21",
      totalCents: 27_588_00,
      supplierTaxId: "B39123450",
    });
    expect(claude).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        purpose: "purchase.extract",
        projectId: s.project.id,
      }),
    );
  });

  it("takes only a PDF, for who records invoices, within the tenant", async () => {
    const s = await setup();
    await expect(
      invoiceExtractionService.readInvoicePdf(s.office, s.orderId, new File(["x"], "a.pdf")),
    ).rejects.toMatchObject({ code: "invalid_file_type" });
    await expect(invoiceExtractionService.readInvoicePdf(s.viewer, s.orderId, pdf())).rejects.toMatchObject({
      status: 403,
    });
    const other = await setup();
    await expect(invoiceExtractionService.readInvoicePdf(other.office, s.orderId, pdf())).rejects.toMatchObject({
      status: 404,
    });
    expect(claude).not.toHaveBeenCalled();
  });
});
