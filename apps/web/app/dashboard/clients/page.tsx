import { redirect } from "next/navigation";

/** Clientes' old address: the app's clients are customers of Ventas now (their app account on each one's page). */
export default function ClientsPage() {
  redirect("/dashboard/ventas/clientes");
}
