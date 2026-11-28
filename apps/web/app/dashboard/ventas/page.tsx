import { redirect } from "next/navigation";

/** Ventas opens on Facturas y cobros. */
export default function SalesPage() {
  redirect("/dashboard/ventas/facturas");
}
