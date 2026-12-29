import { notFound } from "next/navigation";
import { canAdminister, canKeepPurchases } from "@repo/core";
import { getProjectObra } from "../../../actions/obra";
import { getProjects } from "../../../actions/projects";
import { getInvoiceableHitos } from "../../../actions/sales";
import { toObraOptions } from "../../projects/components/obra-options";
import InvoiceableScreen from "./InvoiceableScreen";

/**
 * Ventas › Facturas y cobros: every obra's hitos to invoice and the corrections not seen, for Administración; with
 * `?obra=`, that obra's hitos and payments.
 */
export default async function SalesInvoicesPage({ searchParams }: { searchParams: Promise<{ obra?: string | string[] }> }) {
  const { obra: picked } = await searchParams;
  const obraId = typeof picked === "string" && picked ? picked : null;
  // An obra picked shows its hitos instead of the list: the list isn't read then.
  const [result, options, obra] = await Promise.all([
    obraId ? null : getInvoiceableHitos(),
    getProjects().then(toObraOptions),
    obraId ? getProjectObra(obraId) : null,
  ]);
  if (obraId ? !obra : !result) notFound();
  return (
    <InvoiceableScreen
      hitos={result?.hitos ?? []}
      withdrawn={result?.withdrawn ?? []}
      canMarkSeen={result ? canAdminister(result.role) : false}
      canBill={result ? canKeepPurchases(result.role) : false}
      options={options}
      obra={obraId && obra ? { id: obraId, data: obra.obra } : null}
    />
  );
}
