import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { subcontractorsService, supplierQuotesService, type Ctx } from "@repo/core";
import { files } from "@repo/core/testing";
import { TO_LOGIN } from "../../test/navigation";
import { signInAs } from "../../test/session";
import { exportPurchaseFlow, getNewQuoteForm, getPurchaseFlow } from "./purchase-flow";

// Compras' one list (CV-02) through its server actions: session → core, and what each role may start from it.
// The list itself is covered in packages/core/test/purchase-flow.test.ts.

vi.mock("@repo/core/storage", () => import("@repo/core/testing"));
vi.mock("@repo/auth/context", async () => (await import("../../test/session")).sessionMock);

/** A tenant with an obra and a request for an offer on it; the caller signed in with `role`. */
async function setup(role: Ctx["role"]) {
  const tenant = await createTestTenant();
  const office = { tenantId: tenant.id, userId: (await createTestUser(tenant.id, { role: "administration" })).id, role: "administration" as const };
  const project = await createTestProject(tenant.id);
  const { id: supplierId } = await subcontractorsService.createSubcontractor(
    { ...office, role: "admin" },
    { kind: "company", legalName: "Perfiles Norte S.L.", taxId: "B39123450", address: "Polígono Raos 4", postalCode: "39600", city: "Maliaño" },
  );
  const { quoteId } = await supplierQuotesService.createQuote(office, project.id, {
    subcontractorId: supplierId,
    kind: "subcontract",
    subjectCode: "EST",
    subject: "Estructura LSF",
    requestedOn: "2026-10-02",
    saveIncomplete: true,
  });
  const user = await createTestUser(tenant.id, { role });
  signInAs({ tenantId: tenant.id, userId: user.id, role });
  return { project, quoteId };
}

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-17T10:00:00Z") });
});

afterEach(() => vi.useRealTimers());

describe("purchase flow actions", () => {
  it("read the list, and say Administración asks for offers but does not approve them", async () => {
    const { project, quoteId } = await setup("administration");
    const result = (await getPurchaseFlow({ page: 1, projectId: project.id }))!;
    expect(result).toMatchObject({ canQuote: true, canApprove: false });
    expect(result.flow.rows).toEqual([expect.objectContaining({ id: quoteId, stage: "requested" })]);
    expect(await exportPurchaseFlow({ stage: "requested" })).toEqual([expect.objectContaining({ id: quoteId })]);
    const form = await getNewQuoteForm(project.id);
    expect(form).toMatchObject({ canQuote: true, suppliers: [expect.objectContaining({ name: "Perfiles Norte S.L." })] });
    // With the budget chapters a request can be for, as core lists them.
    expect(form!.chapters).toContainEqual(expect.objectContaining({ code: "03", subjectCode: "EST" }));
  });

  it("let the técnico approve and also ask for offers (managers have Administración's permissions)", async () => {
    await setup("manager");
    expect(await getPurchaseFlow()).toMatchObject({ canQuote: true, canApprove: true });
    expect(await getNewQuoteForm()).toMatchObject({ canQuote: true });
  });

  it("answer null to a filter the service refuses, and nothing of another tenant", async () => {
    const { project } = await setup("viewer");
    expect(await getPurchaseFlow({ stage: "approved" })).toBeNull();
    expect(await exportPurchaseFlow({ kind: "service" })).toEqual([]);
    await setup("admin");
    expect((await getPurchaseFlow({ projectId: project.id }))!.flow.rows).toEqual([]);
  });

  it("send a signed-out caller to the login page", async () => {
    signInAs(null);
    await expect(getPurchaseFlow()).rejects.toEqual(TO_LOGIN);
    await expect(exportPurchaseFlow()).rejects.toEqual(TO_LOGIN);
    await expect(getNewQuoteForm()).rejects.toEqual(TO_LOGIN);
  });
});
