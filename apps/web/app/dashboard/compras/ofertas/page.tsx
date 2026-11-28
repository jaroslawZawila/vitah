import { notFound } from "next/navigation";
import { todayInSpain } from "@repo/core/obra-calc";
import { getProjects } from "../../../actions/projects";
import { getQuoteSuppliers, getQuotes } from "../../../actions/supplier-quotes";
import { toObraOptions } from "../../projects/components/obra-options";
import QuotesScreen from "./QuotesScreen";

/**
 * Compras › Solicitudes de oferta: requests for an offer to one supplier and the offers received. `?obra=` narrows
 * the list to one obra, which is also where «+ Nueva solicitud» puts the new one.
 */
export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ obra?: string }> }) {
  const { obra } = await searchParams;
  const [result, options, form] = await Promise.all([
    getQuotes(obra),
    getProjects().then(toObraOptions),
    obra ? getQuoteSuppliers() : null,
  ]);
  if (!result) notFound();
  return (
    <QuotesScreen
      projectId={obra ?? null}
      options={options}
      quotes={result.list.quotes}
      suppliers={form ?? null}
      canRegister={result.canRegister}
      today={todayInSpain()}
    />
  );
}
