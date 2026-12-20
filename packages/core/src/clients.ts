import { and, asc, clientProfiles, db, eq, isClientUser, isNotNull, pushTokens, users } from "@repo/db";
import { EMAIL_PATTERN, hashPassword, isUniqueViolation, replacePassword } from "./accounts";
import { clientUser, logDeletionRequest } from "./client-account";
import { insertClientAccount, insertLinkedCustomer } from "./customers";
import { requireAdmin, type Ctx } from "./context";
import type { ClientError, ClientListItem } from "./contract";
import { CoreError } from "./errors";
import { logWarn } from "./log";
import { MAX_TEXT } from "./input";
import { passwordSchema } from "./inputs/accounts";
import { clientAccountSchema, clientActiveSchema, clientSchema } from "./inputs/clients";
import { parse } from "./inputs/fields";

// ─── Clients ──────────────────────────────────────────────────────────────────
// Homeowners who use the mobile app. Each is a `users` row with role "client"
// (login: email + password) plus a `client_profiles` row (personal details).
// Managing clients is admin only.
// ─────────────────────────────────────────────────────────────────────────────

const STATUS: Record<ClientError, number> = {
  missing_fields: 400,
  invalid_email: 400,
  invalid_date_of_birth: 400,
  invalid_phone: 400,
  weak_password: 400,
  invalid_active: 400,
  email_exists: 409,
  not_found: 404,
  forbidden: 403,
};

function fail(code: ClientError): never {
  throw new CoreError(code, STATUS[code]);
}

export async function listClients(ctx: Ctx): Promise<ClientListItem[]> {
  requireAdmin(ctx);

  const rows = await db
    .select({
      id: users.id,
      email: users.email,
      active: users.active,
      createdAt: users.createdAt,
      deletionRequestedAt: users.deletionRequestedAt,
      firstName: clientProfiles.firstName,
      surnames: clientProfiles.surnames,
      dateOfBirth: clientProfiles.dateOfBirth,
      address: clientProfiles.address,
      phone: clientProfiles.phone,
    })
    .from(users)
    .leftJoin(clientProfiles, eq(clientProfiles.userId, users.id))
    .where(and(eq(users.tenantId, ctx.tenantId), isClientUser))
    .orderBy(asc(clientProfiles.surnames), asc(clientProfiles.firstName), asc(users.email));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    deletionRequestedAt: row.deletionRequestedAt?.toISOString() ?? null,
  }));
}

/**
 * Marks a client's request for their account to be deleted as handled: the
 * pill on Clientes goes. What the admin did about it (deactivating the
 * account, keeping it) is done by hand elsewhere; nothing is deleted here.
 * A client with no request is left as is.
 */
export async function clearDeletionRequest(ctx: Ctx, clientId: string) {
  requireAdmin(ctx);

  const client = clientUser(ctx.tenantId, clientId);
  const [cleared] = await db
    .update(users)
    .set({ deletionRequestedAt: null })
    .where(and(client, isNotNull(users.deletionRequestedAt)))
    .returning({ id: users.id });
  if (cleared) {
    logDeletionRequest("cleared", ctx.tenantId, clientId);
  } else if (!(await db.query.users.findFirst({ where: client, columns: { id: true } }))) {
    fail("not_found");
  }
  return { id: clientId };
}

/**
 * Closes a client's account (`active: false`) or opens it again (`true`).
 * Body: { active }. Closing signs the app out on every phone at once (the
 * next request is 401) and forgets the phones for pushes; the client can no
 * longer sign in. Nothing is deleted or anonymised: their profile, projects,
 * documents and approvals stay, and a request for deletion stays listed until
 * it is marked handled. Opening again lets them sign in with the password they
 * had; the sessions closing ended stay ended. Asking for the state it already
 * has changes nothing. One `client.account` warn line per change (ids only).
 */
export async function setClientActive(ctx: Ctx, clientId: string, input: Record<string, unknown>) {
  requireAdmin(ctx);

  const { active } = parse(clientActiveSchema, input);
  const client = clientUser(ctx.tenantId, clientId);
  const now = new Date();
  const changed = await db.transaction(async (tx) => {
    const rows = await tx
      .update(users)
      .set(active ? { active, updatedAt: now } : { active, passwordChangedAt: now, updatedAt: now })
      .where(and(client, eq(users.active, !active)))
      .returning({ id: users.id });
    if (rows.length > 0 && !active) await tx.delete(pushTokens).where(eq(pushTokens.userId, clientId));
    return rows.length > 0;
  });
  if (changed) {
    logWarn("client.account", undefined, {
      action: active ? "reopened" : "closed",
      tenantId: ctx.tenantId,
      userId: clientId,
      byUserId: ctx.userId,
    });
  } else if (!(await db.query.users.findFirst({ where: client, columns: { id: true } }))) {
    fail("not_found");
  }
  return { id: clientId };
}

/**
 * Creates a client account, its profile and its customer (Ventas › Clientes), atomically. The portal now sets up an
 * app account from the customer's page (../customers › createAppAccount); this stays for API clients.
 * Body: { firstName, surnames, email, password, dateOfBirth?, address?, phone? }
 */
export async function createClient(ctx: Ctx, input: Record<string, unknown>) {
  requireAdmin(ctx);

  // The account first: what is missing, then the email; then the profile and the password.
  const account = parse(clientAccountSchema, input);
  if (!account.firstName || !account.surnames || !account.email || !account.password) fail("missing_fields");
  if (account.email.length > MAX_TEXT || !EMAIL_PATTERN.test(account.email)) fail("invalid_email");

  const { password, email, ...profile } = parse(clientSchema, input);
  const { firstName, surnames } = profile;
  const passwordHash = await hashPassword(password);

  try {
    const id = await db.transaction(async (tx) => {
      // Staff chose its password and know it: the client picks their own first (../accounts › replacePassword).
      const userId = await insertClientAccount(tx, ctx.tenantId, { email, passwordHash, ...profile });
      // Every client is a customer of Ventas too (the record their homes' documents name).
      await insertLinkedCustomer(tx, ctx, userId, { firstName, surnames, email, phone: profile.phone, address: profile.address });
      return userId;
    });
    return { id };
  } catch (error) {
    // Email taken by a client in any tenant, or by anyone in this tenant.
    if (isUniqueViolation(error)) fail("email_exists");
    throw error;
  }
}

/**
 * Sets the password the client signs in to the app with (within the policy,
 * like any other). Body: { password }
 */
export async function setClientPassword(
  ctx: Ctx,
  clientId: string,
  input: Record<string, unknown>,
) {
  requireAdmin(ctx);

  // A reset also signs the client out of the app on every phone.
  const { password } = parse(passwordSchema, input);
  // Staff chose it: the client is asked for their own.
  const updated = await replacePassword(and(eq(users.id, clientId), eq(users.tenantId, ctx.tenantId), isClientUser), password, {
    mustChange: true,
  });
  if (updated.length === 0) fail("not_found");

  return { id: clientId };
}
