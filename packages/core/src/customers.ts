import {
  and,
  asc,
  clientProfiles,
  customerEvents,
  customerFiles,
  customers,
  db,
  desc,
  eq,
  ilike,
  inArray,
  isClientUser,
  or,
  projects,
  sql,
  users,
  type SQL,
} from "@repo/db";
import { hashPassword, isUniqueViolation } from "./accounts";
import { lapseApprovals, lockProjectRow } from "./budget-approvals";
import { requirePdf } from "./documents";
import { markChanged } from "./changes";
import {
  canAdminister,
  requireAdmin,
  requireAdministration,
  type Ctx,
} from "./context";
import {
  CHANGE_AREAS,
  CUSTOMER_FIELDS,
  customerCode,
  customerName,
  maskIdNumber,
  type CustomerDetail,
  type CustomerError,
  type CustomerEvent,
  type CustomerField,
  type CustomerListItem,
  type CustomerOption,
} from "./contract";
import { CoreError } from "./errors";
import {
  customerAppAccountSchema,
  customerChangesSchema,
  customerSchema,
  projectCustomerSchema,
} from "./inputs/customers";
import { idempotent } from "./idempotency";
import { parse } from "./inputs/fields";
import { groupBy, userNamesById } from "./obra-data";
import { searchPattern } from "./paging";
import { projectInTenant, projectsInTenant, type Tx } from "./project-client";
import {
  openStoredFile,
  sha256Hex,
  storeFiles,
  uploadedName,
  type StoredFile,
} from "./project-files";

// ─── Ventas › Clientes ───────────────────────────────────────────────────────
// The person (or company) buying the home: the record budgets, contracts and hito invoices name (the project points
// at it, `projects.customer_id`). Numbered per tenant (CLI001), never reused, never deleted. Admins, managers and
// Administración keep it; any staff reads it (a viewer with the tax id masked). Each change is kept field by field
// in `customer_events`; the PDFs with their details are kept as uploaded. Their app account is a `users` row
// (role client) linked here, set up from the customer's page by an admin: their projects then show in the app.
// ─────────────────────────────────────────────────────────────────────────────

const STATUS: Record<CustomerError, number> = {
  missing_fields: 400,
  invalid_input: 400,
  invalid_tax_id: 400,
  invalid_email: 400,
  invalid_phone: 400,
  weak_password: 400,
  email_exists: 409,
  has_app_account: 409,
  missing_file: 400,
  invalid_file_type: 400,
  file_too_large: 400,
  customer_not_found: 404,
  project_not_found: 404,
  not_found: 404,
  forbidden: 403,
};

function fail(code: CustomerError): never {
  throw new CoreError(code, STATUS[code]);
}

type CustomerRow = typeof customers.$inferSelect;

const inTenant = (tenantId: string, id: string) =>
  and(eq(customers.id, id), eq(customers.tenantId, tenantId));

/** The tax id as `role` may see it: whole for those who keep the record, masked for anyone else. */
const taxIdFor = (role: Ctx["role"], taxId: string | null) =>
  taxId === null || canAdminister(role) ? taxId : maskIdNumber(taxId);

/** In `tx`: the tenant's next customer number, under the tenant's lock (two at once never get the same). */
async function nextCustomerNumber(tx: Tx, tenantId: string): Promise<number> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`customer_number:${tenantId}`}))`,
  );
  const [row] = await tx
    .select({
      next: sql<number>`coalesce(max(${customers.number}), 0) + 1`.mapWith(
        Number,
      ),
    })
    .from(customers)
    .where(eq(customers.tenantId, tenantId));
  return row?.next ?? 1;
}

/** In `tx`: one entry of the customer's history. */
async function logEvent(
  tx: Tx | typeof db,
  ctx: Pick<Ctx, "tenantId" | "userId">,
  customerId: string,
  action: CustomerEvent["action"],
  detail: Record<string, unknown> = {},
) {
  await tx
    .insert(customerEvents)
    .values({
      tenantId: ctx.tenantId,
      customerId,
      userId: ctx.userId,
      action,
      detail,
    });
}

/** Each customer's projects (not deleted), by customer id. */
async function projectsOf(tenantId: string, customerIds: string[]) {
  const rows =
    customerIds.length === 0
      ? []
      : await db
          .select({
            id: projects.id,
            ref: projects.ref,
            customerId: projects.customerId,
          })
          .from(projects)
          .where(
            and(
              projectsInTenant(tenantId),
              inArray(projects.customerId, customerIds),
            ),
          )
          .orderBy(asc(projects.ref));
  return groupBy(rows, (r) => r.customerId!);
}

/** The tenant's customers with their app account's state, by surname, name and number. */
const customersWithApp = (tenantId: string, where?: SQL) =>
  db
    .select({ customer: customers, appActive: users.active })
    .from(customers)
    .leftJoin(users, eq(users.id, customers.userId))
    .where(and(eq(customers.tenantId, tenantId), where))
    .orderBy(asc(customers.surnames), asc(customers.firstName), asc(customers.number));

function toListItem(
  role: Ctx["role"],
  {
    customer: c,
    appActive,
  }: { customer: CustomerRow; appActive: boolean | null },
  projectList: { id: string; ref: string }[],
): CustomerListItem {
  return {
    id: c.id,
    number: c.number,
    code: customerCode(c.number),
    firstName: c.firstName,
    surnames: c.surnames,
    taxId: taxIdFor(role, c.taxId),
    email: c.email,
    phone: c.phone,
    city: c.city,
    projects: projectList.map(({ id, ref }) => ({ id, ref })),
    app: appActive === null ? "none" : appActive ? "active" : "closed",
  };
}

/**
 * Ventas › Clientes: the tenant's customers by surname and name, searched (`q`) by name, code, tax id, email or
 * phone. Any staff.
 */
export async function listCustomers(
  ctx: Ctx,
  query: { q?: string } = {},
): Promise<CustomerListItem[]> {
  const like = searchPattern(query.q);
  const code = /^cli0*(\d+)$/i.exec(query.q?.replace(/\s/g, "") ?? "");
  const rows = await customersWithApp(
    ctx.tenantId,
    like
      ? or(
              ilike(
                sql`concat_ws(' ', ${customers.firstName}, ${customers.surnames})`,
                like,
              ),
              ilike(customers.email, like),
              ilike(customers.phone, like),
              // A tax id is searched whole by those who see it whole.
              canAdminister(ctx.role)
                ? ilike(customers.taxId, like.replace(/[\s.\-/]/g, ""))
                : undefined,
              code ? eq(customers.number, Number(code[1])) : undefined,
            )
      : undefined,
  );
  const byCustomer = await projectsOf(
    ctx.tenantId,
    rows.map((r) => r.customer.id),
  );
  return rows.map((row) =>
    toListItem(ctx.role, row, byCustomer.get(row.customer.id) ?? []),
  );
}

/** The customers to pick a project's from, by name. Any staff. */
export async function listCustomerOptions(ctx: Ctx): Promise<CustomerOption[]> {
  const rows = await customersWithApp(ctx.tenantId);
  return rows.map(({ customer, appActive }) => ({
    id: customer.id,
    code: customerCode(customer.number),
    name: customerName(customer),
    hasApp: appActive === true,
  }));
}

/** The tenant's customer `id` (locked in `run` with `lock`), or `customer_not_found`. */
export async function requireCustomer(
  tenantId: string,
  id: string,
  run: Tx | typeof db = db,
  lock = false,
) {
  const query = run.select().from(customers).where(inTenant(tenantId, id));
  const [row] = lock ? await query.for("update") : await query;
  if (!row) fail("customer_not_found");
  return row;
}

/** One customer, whole: their projects, app account, PDFs and history (newest first). Any staff. */
export async function getCustomer(
  ctx: Ctx,
  id: string,
): Promise<CustomerDetail> {
  const customer = await requireCustomer(ctx.tenantId, id);
  const [byCustomer, account, files, events] = await Promise.all([
    projectsOf(ctx.tenantId, [id]),
    customer.userId
      ? db.query.users.findFirst({
          where: and(
            eq(users.id, customer.userId),
            eq(users.tenantId, ctx.tenantId),
            isClientUser,
          ),
          columns: {
            id: true,
            email: true,
            active: true,
            deletionRequestedAt: true,
          },
        })
      : undefined,
    db
      .select()
      .from(customerFiles)
      .where(
        and(
          eq(customerFiles.customerId, id),
          eq(customerFiles.tenantId, ctx.tenantId),
        ),
      )
      .orderBy(desc(customerFiles.createdAt)),
    db
      .select()
      .from(customerEvents)
      .where(
        and(
          eq(customerEvents.customerId, id),
          eq(customerEvents.tenantId, ctx.tenantId),
        ),
      )
      .orderBy(desc(customerEvents.createdAt)),
  ]);
  const names = await userNamesById(ctx.tenantId, [
    ...files.map((f) => f.uploadedById),
    ...events.map((e) => e.userId),
  ]);
  const nameOf = (userId: string | null) =>
    userId ? (names.get(userId) ?? null) : null;
  const item = toListItem(
    ctx.role,
    { customer, appActive: account?.active ?? null },
    byCustomer.get(id) ?? [],
  );
  return {
    ...item,
    address: customer.address,
    postalCode: customer.postalCode,
    province: customer.province,
    createdAt: customer.createdAt.toISOString(),
    appAccount: account
      ? {
          userId: account.id,
          email: account.email,
          active: account.active,
          deletionRequestedAt:
            account.deletionRequestedAt?.toISOString() ?? null,
        }
      : null,
    files: files.map((f) => ({
      id: f.id,
      filename: f.filename,
      sizeBytes: f.sizeBytes,
      uploadedBy: nameOf(f.uploadedById),
      createdAt: f.createdAt.toISOString(),
    })),
    events: events.map((e) => ({
      id: e.id,
      at: e.createdAt.toISOString(),
      userName: nameOf(e.userId),
      action: e.action,
      detail: maskedDetail(ctx.role, e.action, e.detail),
    })) as CustomerEvent[],
    canEdit: canAdminister(ctx.role),
    canManageApp: ctx.role === "admin",
  };
}

/** A change's tax id, as `role` may see it. */
function maskedDetail(
  role: Ctx["role"],
  action: string,
  detail: Record<string, unknown>,
) {
  if (action !== "updated" || canAdminister(role)) return detail;
  const changes = (detail.changes ?? {}) as Partial<
    Record<CustomerField, { from: string | null; to: string | null }>
  >;
  const taxId = changes.taxId;
  if (!taxId) return detail;
  return {
    ...detail,
    changes: {
      ...changes,
      taxId: { from: taxIdFor(role, taxId.from), to: taxIdFor(role, taxId.to) },
    },
  };
}

/**
 * Body: { firstName, surnames?, taxId?, email?, phone?, address?, postalCode?, city?, province? } — a new customer,
 * numbered after the tenant's last, with an optional idempotency key. → { id, code }
 */
export async function createCustomer(ctx: Ctx, input: Record<string, unknown>) {
  requireAdministration(ctx);
  const fields = parse(customerSchema, input);
  // Sent again with its idempotency key (a double click, a retry): the first customer, no second number taken.
  return idempotent<{ id: string; code: string }>(ctx, "customer.create", {}, input, (once) =>
    db.transaction((tx) => once(tx, async () => {
    const number = await nextCustomerNumber(tx, ctx.tenantId);
    const [created] = await tx
      .insert(customers)
      .values({
        tenantId: ctx.tenantId,
        number,
        ...fields,
        createdById: ctx.userId,
      })
      .returning({ id: customers.id });
    await logEvent(tx, ctx, created!.id, "created");
    return { id: created!.id, code: customerCode(number) };
  })),
  );
}

/** The fields a linked app account's profile repeats, kept in step: the name the app shows, phone and address. */
async function syncProfile(tx: Tx, customer: CustomerRow) {
  if (!customer.userId) return;
  await tx
    .update(clientProfiles)
    .set({
      firstName: customer.firstName,
      surnames: customer.surnames ?? "",
      phone: customer.phone,
      address: customer.address,
      updatedAt: new Date(),
    })
    .where(eq(clientProfiles.userId, customer.userId));
  await tx
    .update(users)
    .set({ name: customerName(customer), updatedAt: new Date() })
    .where(and(eq(users.id, customer.userId), isClientUser));
}

/**
 * Body: any of the record's fields (a key not sent keeps its value; null or blank clears an optional one). Logs each
 * field that changed, before and after; nothing changed logs nothing. → { id }
 */
export async function updateCustomer(
  ctx: Ctx,
  id: string,
  input: Record<string, unknown>,
) {
  requireAdministration(ctx);
  const sent = parse(customerChangesSchema, input);
  await db.transaction(async (tx) => {
    const before = await requireCustomer(ctx.tenantId, id, tx, true);
    const changes: Partial<
      Record<CustomerField, { from: string | null; to: string | null }>
    > = {};
    for (const field of CUSTOMER_FIELDS) {
      const to = sent[field];
      if (to === undefined || to === before[field]) continue;
      changes[field] = { from: before[field], to };
    }
    if (Object.keys(changes).length === 0) return;
    const set = Object.fromEntries(
      Object.entries(changes).map(([field, change]) => [field, change.to]),
    );
    const [after] = await tx
      .update(customers)
      .set(set)
      .where(inTenant(ctx.tenantId, id))
      .returning();
    await syncProfile(tx, after!);
    await logEvent(tx, ctx, id, "updated", { changes });
  });
  return { id };
}

/** Body (multipart form): { file } — a PDF with the customer's details (≤ 4 MB), kept as uploaded. → { fileId } */
export async function addCustomerFile(
  ctx: Ctx,
  id: string,
  input: Record<string, unknown>,
) {
  requireAdministration(ctx);
  await requireCustomer(ctx.tenantId, id);
  const file = await requirePdf(input.file);
  const fileId = crypto.randomUUID();
  const pathname = `tenants/${ctx.tenantId}/customers/${id}/${fileId}.pdf`;
  const filename = uploadedName(file, "Datos del cliente.pdf");
  const sha256 = await sha256Hex(file);
  await storeFiles(
    [{ pathname, body: file, contentType: "application/pdf" }],
    () =>
      db.transaction(async (tx) => {
        await tx
          .insert(customerFiles)
          .values({
            id: fileId,
            tenantId: ctx.tenantId,
            customerId: id,
            filename,
            pathname,
            sizeBytes: file.size,
            sha256,
            uploadedById: ctx.userId,
          });
        await logEvent(tx, ctx, id, "file_added", {
          filename,
          sizeBytes: file.size,
        });
      }),
  );
  return { fileId };
}

/** One of the customer's PDFs, for any staff of the tenant. */
export async function openCustomerFile(
  ctx: Ctx,
  id: string,
  fileId: string,
): Promise<StoredFile> {
  const [file] = await db
    .select()
    .from(customerFiles)
    .where(
      and(
        eq(customerFiles.id, fileId),
        eq(customerFiles.customerId, id),
        eq(customerFiles.tenantId, ctx.tenantId),
      ),
    );
  if (!file) fail("not_found");
  return openStoredFile({
    pathname: file.pathname,
    filename: file.filename,
    contentType: "application/pdf",
    sizeBytes: file.sizeBytes,
  });
}

// ─── The app account ─────────────────────────────────────────────────────────

/** In `tx`: a new app login (role client) and its profile; staff chose its password, so the client picks their own first. */
export async function insertClientAccount(
  tx: Tx,
  tenantId: string,
  account: {
    email: string;
    passwordHash: string;
    firstName: string;
    surnames: string;
    address?: string | null;
    phone?: string | null;
    dateOfBirth?: string | null;
  },
) {
  const { email, passwordHash, ...profile } = account;
  const [user] = await tx
    .insert(users)
    .values({
      tenantId,
      email,
      name: customerName(profile),
      passwordHash,
      role: "client",
      mustChangePassword: true,
    })
    .returning({ id: users.id });
  await tx
    .insert(clientProfiles)
    .values({ userId: user!.id, tenantId, ...profile });
  return user!.id;
}

/** In `tx`: a customer for an app account made without one (an older API client's POST /api/v1/clients). */
export async function insertLinkedCustomer(
  tx: Tx,
  ctx: Pick<Ctx, "tenantId" | "userId">,
  userId: string,
  fields: {
    firstName: string;
    surnames: string;
    email: string;
    phone?: string | null;
    address?: string | null;
  },
) {
  const number = await nextCustomerNumber(tx, ctx.tenantId);
  const [created] = await tx
    .insert(customers)
    .values({
      tenantId: ctx.tenantId,
      number,
      firstName: fields.firstName,
      surnames: fields.surnames || null,
      email: fields.email,
      phone: fields.phone ?? null,
      address: fields.address ?? null,
      userId,
      createdById: ctx.userId,
    })
    .returning({ id: customers.id });
  await logEvent(tx, ctx, created!.id, "created", { from: "app_account" });
  return created!.id;
}

/** In `tx`: the customer's projects without an app client get theirs. → the projects it gave it to. */
async function attachToProjects(
  tx: Tx,
  tenantId: string,
  customerId: string,
  userId: string,
) {
  const rows = await tx
    .update(projects)
    .set({ clientUserId: userId, updatedAt: new Date() })
    .where(
      and(
        projectsInTenant(tenantId),
        eq(projects.customerId, customerId),
        sql`${projects.clientUserId} is null`,
      ),
    )
    .returning({ id: projects.id });
  return rows.map((r) => r.id);
}

/**
 * Body: { email, password } — an app account for the customer (admins): a client login with the customer's name,
 * phone and address, which must choose their own password first. Their projects without an app client get it.
 * One already linked: `has_app_account`; an email any client or this tenant's user has: `email_exists`. → { userId }
 */
export async function createAppAccount(
  ctx: Ctx,
  id: string,
  input: Record<string, unknown>,
) {
  requireAdmin(ctx);
  await requireCustomer(ctx.tenantId, id);
  const { email, password } = parse(customerAppAccountSchema, input);
  const passwordHash = await hashPassword(password);
  try {
    const { userId, attached } = await db.transaction(async (tx) => {
      const customer = await requireCustomer(ctx.tenantId, id, tx, true);
      if (customer.userId) fail("has_app_account");
      const userId = await insertClientAccount(tx, ctx.tenantId, {
        email,
        passwordHash,
        firstName: customer.firstName,
        surnames: customer.surnames ?? "",
        address: customer.address,
        phone: customer.phone,
      });
      await tx
        .update(customers)
        .set({ userId })
        .where(inTenant(ctx.tenantId, id));
      await logEvent(tx, ctx, id, "app_account_linked", { email });
      return {
        userId,
        attached: await attachToProjects(tx, ctx.tenantId, id, userId),
      };
    });
    // Each home the client now sees reloads in an app open on another of theirs.
    await Promise.all(
      attached.map((projectId) =>
        markChanged(ctx.tenantId, projectId, CHANGE_AREAS),
      ),
    );
    return { userId };
  } catch (error) {
    if (isUniqueViolation(error)) fail("email_exists");
    throw error;
  }
}

// ─── A project's customer ────────────────────────────────────────────────────

/** In `tx`: the customer's app account if it is an open client login of the tenant. */
async function openAccountOf(
  tx: Tx,
  tenantId: string,
  customer: CustomerRow | null,
) {
  if (!customer?.userId) return null;
  const user = await tx.query.users.findFirst({
    where: and(
      eq(users.id, customer.userId),
      eq(users.tenantId, tenantId),
      isClientUser,
      eq(users.active, true),
    ),
    columns: { id: true },
  });
  return user?.id ?? null;
}

/**
 * In `tx`, the project's row locked by the caller: sets its customer (or none) and gives the project that
 * customer's open app account as its client (or none). A change of client lapses a budget approval waiting on the
 * old one. → whether the client changed.
 */
export async function applyProjectCustomer(
  tx: Tx,
  ctx: Pick<Ctx, "tenantId" | "userId">,
  projectId: string,
  current: { clientUserId: string | null },
  customer: CustomerRow | null,
) {
  const clientUserId = await openAccountOf(tx, ctx.tenantId, customer);
  const clientChanged = clientUserId !== current.clientUserId;
  await tx
    .update(projects)
    .set({
      customerId: customer?.id ?? null,
      ...(clientChanged ? { clientUserId } : {}),
      updatedAt: new Date(),
    })
    .where(projectInTenant(ctx.tenantId, projectId));
  if (clientChanged) await lapseApprovals(tx, projectId, ctx.userId);
  return clientChanged;
}

/** In `tx`: the customer linked to an app account, if any. */
export async function customerOfUser(tx: Tx, tenantId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(customers)
    .where(and(eq(customers.userId, userId), eq(customers.tenantId, tenantId)));
  return row ?? null;
}

/**
 * Body: { customerId } (null for none) — the project's customer: what its budgets, contract and invoices name. The
 * project's app client follows: the customer's open app account, or none. Admins, managers and Administración.
 */
export async function setProjectCustomer(
  ctx: Ctx,
  projectId: string,
  input: Record<string, unknown>,
) {
  requireAdministration(ctx);
  const { customerId } = parse(projectCustomerSchema, input);
  const clientChanged = await db.transaction(async (tx) => {
    // The project's row first, as every write on its approval requests takes it.
    const project = await lockProjectRow(tx, ctx.tenantId, projectId);
    const customer = customerId ? await requireCustomer(ctx.tenantId, customerId, tx) : null;
    return applyProjectCustomer(tx, ctx, projectId, project, customer);
  });
  if (clientChanged) await markChanged(ctx.tenantId, projectId, CHANGE_AREAS);
  return { projectId };
}
