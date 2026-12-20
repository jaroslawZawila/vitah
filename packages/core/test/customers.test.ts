import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clientProfiles, db, eq, projects, users } from "@repo/db";
import {
  createTestProject,
  createTestTenant,
  createTestUser,
  resetDatabase,
} from "@repo/db/testing";
import {
  clientsService,
  customersService as svc,
  MAX_DOCUMENT_BYTES,
  projectClientService,
  projectsService,
  type Ctx,
} from "../src";
import { projectClientNames, projectIdentity } from "../src/budget-identity";
import { files } from "../src/testing";

vi.mock("../src/storage", () => import("../src/testing"));

const pdf = (text = "%PDF-1.7 dni") =>
  new File([text], "dni.pdf", { type: "application/pdf" });

const ana = {
  firstName: "Ana",
  surnames: "García López",
  taxId: "12345678-z",
  email: "Ana@Example.com",
  phone: "+34 600 123 456",
  address: "Calle del Sol 5",
  postalCode: "39001",
  city: "Santander",
  province: "Cantabria",
};

async function setup() {
  const tenant = await createTestTenant();
  const role = async (r: Ctx["role"]): Promise<Ctx> => ({
    tenantId: tenant.id,
    userId: (await createTestUser(tenant.id, { role: r, name: `${r} user` }))
      .id,
    role: r,
  });
  return {
    tenant,
    admin: await role("admin"),
    office: await role("administration"),
    viewer: await role("viewer"),
  };
}

beforeEach(async () => {
  await resetDatabase();
  files.clear();
});

describe("a customer's record", () => {
  it("is numbered per tenant, normalised and kept with its history", async () => {
    const s = await setup();
    const first = await svc.createCustomer(s.office, ana);
    const second = await svc.createCustomer(s.office, {
      firstName: "Promociones Norte SL",
      taxId: "B39123450",
    });
    expect([first.code, second.code]).toEqual(["CLI001", "CLI002"]);
    // Another tenant starts at 1.
    const other = await setup();
    expect(
      (await svc.createCustomer(other.office, { firstName: "Luis" })).code,
    ).toBe("CLI001");

    const customer = await svc.getCustomer(s.office, first.id);
    expect(customer).toMatchObject({
      code: "CLI001",
      firstName: "Ana",
      surnames: "García López",
      taxId: "12345678Z",
      email: "ana@example.com",
      city: "Santander",
      projects: [],
      app: "none",
      appAccount: null,
      canEdit: true,
      canManageApp: false,
    });
    expect(customer.events).toMatchObject([
      { action: "created", userName: "administration user" },
    ]);
  });

  it("is created once when sent twice under its idempotency key", async () => {
    const s = await setup();
    const body = { firstName: "Ana", idempotencyKey: "customer-key-00000001" };
    const [first, second] = await Promise.all([svc.createCustomer(s.office, body), svc.createCustomer(s.office, body)]);
    expect(second).toEqual(first);
    expect(await svc.listCustomers(s.office)).toHaveLength(1);
    // The next one takes the next number.
    expect((await svc.createCustomer(s.office, { firstName: "Luis" })).code).toBe("CLI002");
  });

  it("refuses what doesn't check", async () => {
    const s = await setup();
    await expect(
      svc.createCustomer(s.office, { surnames: "Sin nombre" }),
    ).rejects.toMatchObject({ code: "missing_fields", status: 400 });
    await expect(
      svc.createCustomer(s.office, { firstName: "Ana", taxId: "12345678A" }),
    ).rejects.toMatchObject({ code: "invalid_tax_id" });
    await expect(
      svc.createCustomer(s.office, { firstName: "Ana", email: "ana@" }),
    ).rejects.toMatchObject({ code: "invalid_email" });
    await expect(
      svc.createCustomer(s.office, { firstName: "Ana", phone: "llámame" }),
    ).rejects.toMatchObject({ code: "invalid_phone" });
  });

  it("logs each field changed, before and after, and nothing when nothing changed", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    await svc.updateCustomer(s.admin, id, {
      city: "Torrelavega",
      phone: "",
      firstName: "Ana",
    });
    await svc.updateCustomer(s.admin, id, { city: "Torrelavega" });
    const customer = await svc.getCustomer(s.office, id);
    expect(customer).toMatchObject({ city: "Torrelavega", phone: null });
    expect(customer.events).toMatchObject([
      {
        action: "updated",
        userName: "admin user",
        detail: {
          changes: {
            city: { from: "Santander", to: "Torrelavega" },
            phone: { from: "+34 600 123 456", to: null },
          },
        },
      },
      { action: "created" },
    ]);
  });

  it("is kept by Administración's roles; a viewer reads it with the tax id masked", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    await svc.updateCustomer(s.office, id, { taxId: "X1234567L" });
    await expect(svc.createCustomer(s.viewer, ana)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      svc.updateCustomer(s.viewer, id, { city: "Laredo" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      svc.addCustomerFile(s.viewer, id, { file: pdf() }),
    ).rejects.toMatchObject({ status: 403 });

    const seen = await svc.getCustomer(s.viewer, id);
    expect(seen).toMatchObject({ taxId: "X•••567L", canEdit: false });
    expect(seen.events[0]).toMatchObject({
      detail: { changes: { taxId: { from: "12•••678Z", to: "X•••567L" } } },
    });
    expect((await svc.listCustomers(s.viewer))[0]!.taxId).toBe("X•••567L");
  });

  it("keeps its PDFs as uploaded, refusing anything else", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    await expect(svc.addCustomerFile(s.office, id, {})).rejects.toMatchObject({
      code: "missing_file",
    });
    await expect(
      svc.addCustomerFile(s.office, id, { file: new File(["hola"], "a.txt") }),
    ).rejects.toMatchObject({ code: "invalid_file_type" });
    await expect(
      svc.addCustomerFile(s.office, id, {
        file: new File([new Uint8Array(MAX_DOCUMENT_BYTES + 1)], "a.pdf"),
      }),
    ).rejects.toMatchObject({ code: "file_too_large" });
    const { fileId } = await svc.addCustomerFile(s.office, id, { file: pdf() });
    await svc.addCustomerFile(s.office, id, { file: pdf("%PDF-2 reserva") });

    const customer = await svc.getCustomer(s.viewer, id);
    expect(customer.files.map((f) => f.filename)).toEqual([
      "dni.pdf",
      "dni.pdf",
    ]);
    expect(customer.events.map((e) => e.action)).toEqual([
      "file_added",
      "file_added",
      "created",
    ]);
    const file = await svc.openCustomerFile(s.viewer, id, fileId);
    expect(await new Response(file.body).text()).toBe("%PDF-1.7 dni");
  });

  it("is searched by name, code, tax id, email or phone", async () => {
    const s = await setup();
    await svc.createCustomer(s.office, ana);
    await svc.createCustomer(s.office, {
      firstName: "Luis",
      surnames: "Pérez",
      email: "luis@example.com",
    });
    const names = async (q: string, ctx = s.office) =>
      (await svc.listCustomers(ctx, { q })).map((c) => c.firstName);
    expect(await names("")).toEqual(["Ana", "Luis"]);
    expect(await names("garcía")).toEqual(["Ana"]);
    expect(await names("CLI002")).toEqual(["Luis"]);
    expect(await names("12345678")).toEqual(["Ana"]);
    // A viewer, who sees the tax id masked, doesn't search by it.
    expect(await names("12345678", s.viewer)).toEqual([]);
    expect(await names("luis@")).toEqual(["Luis"]);
    expect(await names("600 123")).toEqual(["Ana"]);
    expect(await names("100%")).toEqual([]);
  });

  it("is the tenant's own", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    const { fileId } = await svc.addCustomerFile(s.office, id, { file: pdf() });
    const other = await setup();
    expect(await svc.listCustomers(other.office)).toEqual([]);
    expect(await svc.listCustomerOptions(other.office)).toEqual([]);
    await expect(svc.getCustomer(other.office, id)).rejects.toMatchObject({
      code: "customer_not_found",
      status: 404,
    });
    await expect(
      svc.updateCustomer(other.office, id, { city: "Laredo" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      svc.openCustomerFile(other.office, id, fileId),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      svc.createAppAccount(other.admin, id, {
        email: "x@example.com",
        password: "S3cret-pass",
      }),
    ).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("a project's customer", () => {
  it("names the project's documents and gives it the customer's open app account", async () => {
    const s = await setup();
    const client = await createTestUser(s.tenant.id, {
      role: "client",
      name: "Cuenta App",
    });
    const project = await createTestProject(s.tenant.id, {
      clientUserId: client.id,
    });
    const { id } = await svc.createCustomer(s.office, ana);

    // A customer without an app account: the project's documents name them, and it has no app client.
    await svc.setProjectCustomer(s.office, project.id, { customerId: id });
    expect(await projectIdentity(s.tenant.id, project.id)).toMatchObject({
      client: "Ana García López",
    });
    expect(
      (await projectClientNames(s.tenant.id, [project.id])).get(project.id),
    ).toBe("Ana García López");
    const [row] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, project.id));
    expect(row).toMatchObject({ customerId: id, clientUserId: null });
    expect((await svc.getCustomer(s.viewer, id)).projects).toEqual([
      { id: project.id, ref: project.ref },
    ]);

    await svc.setProjectCustomer(s.office, project.id, { customerId: null });
    expect(
      (await db.select().from(projects).where(eq(projects.id, project.id)))[0]!
        .customerId,
    ).toBeNull();
  });

  it("is Administración's roles' to set, among the tenant's customers", async () => {
    const s = await setup();
    const project = await createTestProject(s.tenant.id);
    const { id } = await svc.createCustomer(s.office, ana);
    await expect(
      svc.setProjectCustomer(s.viewer, project.id, { customerId: id }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      svc.setProjectCustomer(s.office, project.id, {}),
    ).rejects.toMatchObject({ code: "missing_fields" });
    const other = await setup();
    await expect(
      svc.setProjectCustomer(other.office, project.id, { customerId: id }),
    ).rejects.toMatchObject({ code: "project_not_found" });
    const theirs = await createTestProject(other.tenant.id);
    await expect(
      svc.setProjectCustomer(other.office, theirs.id, { customerId: id }),
    ).rejects.toMatchObject({ code: "customer_not_found" });
  });

  it("decides the app client when a project is created with both a customer and a client", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    const other = await createTestUser(s.tenant.id, { role: "client" });
    const { id: projectId } = await projectsService.createProject(s.admin, { ref: "VTH-BOTH", address: "Calle 1", customerId: id, clientId: other.id });
    const [row] = await db.select().from(projects).where(eq(projects.id, projectId));
    // The customer has no app account: the client sent beside it is not given the home.
    expect(row).toMatchObject({ customerId: id, clientUserId: null });
  });

  it("is set when a project is created for them", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    await svc.createAppAccount(s.admin, id, {
      email: "ana.app@example.com",
      password: "S3cret-pass",
    });
    const manager: Ctx = { ...s.admin, role: "manager" };
    const { id: projectId } = await projectsService.createProject(manager, {
      ref: "VTH-NEW",
      address: "Calle Nueva 1",
      customerId: id,
    });
    const [row] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId));
    const customer = await svc.getCustomer(s.office, id);
    expect(row).toMatchObject({
      customerId: id,
      clientUserId: customer.appAccount!.userId,
    });
  });
});

describe("a customer's app account", () => {
  it("is set up by an admin with the customer's name, and their homes get it", async () => {
    const s = await setup();
    const { id } = await svc.createCustomer(s.office, ana);
    const project = await createTestProject(s.tenant.id);
    await svc.setProjectCustomer(s.office, project.id, { customerId: id });

    await expect(
      svc.createAppAccount(s.office, id, {
        email: "ana.app@example.com",
        password: "S3cret-pass",
      }),
    ).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      svc.createAppAccount(s.admin, id, {
        email: "ana.app@example.com",
        password: "corta",
      }),
    ).rejects.toMatchObject({
      code: "weak_password",
    });
    const { userId } = await svc.createAppAccount(s.admin, id, {
      email: " Ana.App@Example.com",
      password: "S3cret-pass",
    });

    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });
    expect(user).toMatchObject({
      role: "client",
      email: "ana.app@example.com",
      name: "Ana García López",
      mustChangePassword: true,
    });
    expect(await bcrypt.compare("S3cret-pass", user!.passwordHash!)).toBe(true);
    expect(
      await db.query.clientProfiles.findFirst({
        where: eq(clientProfiles.userId, userId),
      }),
    ).toMatchObject({
      firstName: "Ana",
      surnames: "García López",
      address: "Calle del Sol 5",
    });
    expect(
      (await db.select().from(projects).where(eq(projects.id, project.id)))[0]!
        .clientUserId,
    ).toBe(userId);
    const customer = await svc.getCustomer(s.admin, id);
    expect(customer).toMatchObject({
      app: "active",
      canManageApp: true,
      appAccount: { userId, email: "ana.app@example.com", active: true },
    });
    expect(customer.events[0]).toMatchObject({
      action: "app_account_linked",
      detail: { email: "ana.app@example.com" },
    });

    // One account per customer; an email taken is refused.
    await expect(
      svc.createAppAccount(s.admin, id, {
        email: "otra@example.com",
        password: "S3cret-pass",
      }),
    ).rejects.toMatchObject({
      code: "has_app_account",
    });
    const { id: luis } = await svc.createCustomer(s.office, {
      firstName: "Luis",
    });
    await expect(
      svc.createAppAccount(s.admin, luis, {
        email: "ana.app@example.com",
        password: "S3cret-pass",
      }),
    ).rejects.toMatchObject({
      code: "email_exists",
    });

    // The record's name and phone follow on the account's profile.
    await svc.updateCustomer(s.office, id, {
      surnames: "García",
      phone: "+34 611 000 000",
    });
    expect(
      await db.query.clientProfiles.findFirst({
        where: eq(clientProfiles.userId, userId),
      }),
    ).toMatchObject({
      surnames: "García",
      phone: "+34 611 000 000",
    });
    expect(
      (await db.query.users.findFirst({ where: eq(users.id, userId) }))!.name,
    ).toBe("Ana García");
  });

  it("comes with a customer when made the old way, and brings it to the project it is attached to", async () => {
    const s = await setup();
    const { id: userId } = await clientsService.createClient(s.admin, {
      firstName: "Marta",
      surnames: "Ruiz",
      email: "marta@example.com",
      password: "S3cret-pass",
    });
    const [customer] = await svc.listCustomers(s.office);
    expect(customer).toMatchObject({
      code: "CLI001",
      firstName: "Marta",
      surnames: "Ruiz",
      email: "marta@example.com",
      app: "active",
    });

    const project = await createTestProject(s.tenant.id);
    await projectClientService.assignProjectClient(s.admin, project.id, {
      clientId: userId,
    });
    expect(
      (await db.select().from(projects).where(eq(projects.id, project.id)))[0],
    ).toMatchObject({
      clientUserId: userId,
      customerId: customer!.id,
    });
    await projectClientService.unassignProjectClient(s.admin, project.id);
    expect(
      (await db.select().from(projects).where(eq(projects.id, project.id)))[0],
    ).toMatchObject({
      clientUserId: null,
      customerId: null,
    });
  });
});
