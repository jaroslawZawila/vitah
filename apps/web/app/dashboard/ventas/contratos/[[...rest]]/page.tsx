import { redirect } from "next/navigation";

/**
 * The old Ventas › Contratos (its list and each contract's page), retired from the portal on 2026-12-29: contracts are
 * kept outside it. Those already made stay stored, and `/api/v1/sales/contracts` still serves them.
 */
export default function OldContractsPage() {
  redirect("/dashboard/ventas/facturas");
}
