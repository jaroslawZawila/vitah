import { redirect } from "next/navigation";
import { companyFlowHref } from "../../projects/[id]/components/purchasing/links";

/**
 * The old Compras › Solicitudes de oferta list: the requests are rows of Compras' one list now (CV-02), where this
 * address goes, keeping its obra (`?obra=`). A request's page (`ofertas/[quoteId]`) and the new one's form
 * (`ofertas/nueva`) stay here.
 */
export default async function OldQuotesPage({ searchParams }: { searchParams: Promise<{ obra?: string }> }) {
  const { obra } = await searchParams;
  redirect(companyFlowHref(obra || undefined));
}
