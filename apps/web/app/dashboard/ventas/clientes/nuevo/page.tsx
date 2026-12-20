import { requireSession, forbidden } from "../../../../../lib/access";
import { canAdminister } from "@repo/core";
import CustomerFormScreen from "../CustomerFormScreen";

/** Ventas › Clientes › Nuevo: Administración's roles. */
export default async function NewCustomerPage() {
  const ctx = await requireSession();
  if (!canAdminister(ctx.role)) forbidden();
  return <CustomerFormScreen />;
}
