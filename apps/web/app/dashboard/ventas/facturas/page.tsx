import { notFound } from "next/navigation";
import { getInvoiceableHitos } from "../../../actions/sales";
import InvoiceableScreen from "./InvoiceableScreen";

/** Ventas › Facturas y cobros: every obra's hitos met and not invoiced yet, for Administración to invoice. */
export default async function SalesInvoicesPage() {
  const result = await getInvoiceableHitos();
  if (!result) notFound();
  return <InvoiceableScreen hitos={result.hitos} />;
}
