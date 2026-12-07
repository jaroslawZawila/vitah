import type { StaffRole } from "@repo/db";
import { forbidden } from "./errors";

/** Roles that can act through `Ctx`. Clients (mobile app users) never do. */
export type UserRole = StaffRole;

/**
 * Who is making the call. Every core function takes this as its first
 * argument and scopes all queries to `tenantId`.
 *
 * Built by the transport layer: from the NextAuth session (portal server
 * actions) or from the Bearer token (/api/v1 route handlers).
 */
export type Ctx = {
  tenantId: string;
  userId: string;
  role: UserRole;
};

export function requireAdmin(ctx: Ctx) {
  if (ctx.role !== "admin") throw forbidden();
}

/** Admins and managers change a project and its data; viewers only read. */
export function canEdit(role: UserRole) {
  return role === "admin" || role === "manager";
}

/** Only admins approve or reject a purchase request. @deprecated with those requests (CV-07): /api/v1 only. */
export const canDecideRequest = (role: UserRole) => role === "admin";

export function requireEditor(ctx: Ctx) {
  if (!canEdit(ctx.role)) throw forbidden();
}

/**
 * Technical decisions (approving a supplier's offer, accepting a revision, starting and finishing works) are the
 * technician's: admins and managers. Administración never takes them.
 */
export const canDecideTechnically = canEdit;

export function requireTechnician(ctx: Ctx) {
  if (!canDecideTechnically(ctx.role)) throw forbidden();
}

/**
 * Administración formalises and records what was decided: quote requests and received offers, orders, invoices,
 * payments, remittances and bank accounts, contracts and collections. Admins and managers can too (the client's
 * call: for now they have everything enabled); viewers only read, and Administración still takes no technical
 * decision (`requireTechnician`). Today's screens keep their own rule (`canEdit`): this one guards only the features
 * built for the role.
 */
export function canAdminister(role: UserRole) {
  return role === "admin" || role === "manager" || role === "administration";
}

export function requireAdministration(ctx: Ctx) {
  if (!canAdminister(ctx.role)) throw forbidden();
}

/**
 * What Administración records in Compras once the técnico decided (an order's documents and status, a modificado,
 * supplier invoices and payments): the técnico's roles keep doing it as before, and Administración can too. The same
 * roles as `canAdminister` today; kept apart because the two may part again.
 */
export function canKeepPurchases(role: UserRole) {
  return canEdit(role) || canAdminister(role);
}

export function requirePurchaseClerk(ctx: Ctx) {
  if (!canKeepPurchases(ctx.role)) throw forbidden();
}
