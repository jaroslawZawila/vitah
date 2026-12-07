import { notFound, redirect } from "next/navigation";
import { lastPageUrl, type SearchParams } from "../../../lib/list-query";
import { getPurchaseFlow, getPurchaseSummary } from "../../actions/purchase-flow";
import ComprasScreen from "./ComprasScreen";
import { flowPage, oldOrdersRedirect, parseFlowQuery } from "./list-query";

/**
 * Compras (all obras): every purchase of the company in one list, each at its stage (CV-02), a page at a time.
 * Its filters are in the URL (`?etapa=&obra=&proveedor=&tipo=&retraso=1&q=&page=`): the server applies them. The
 * old Pedidos list's addresses (`?estado=`, `?desde=`, `?vista=proveedores`…) come here as the list's.
 */
export default async function CompanyPurchasesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const old = oldOrdersRedirect(params);
  if (old) redirect(old);
  const query = parseFlowQuery(params);
  const [result, summary] = await Promise.all([getPurchaseFlow(flowPage(query)), getPurchaseSummary()]);
  if (!result) notFound();
  // A page past the end (an order cancelled on the last one, an old bookmark): the last there is.
  const last = lastPageUrl("/dashboard/compras", params, result.flow.paging);
  if (last) redirect(last);
  return (
    <ComprasScreen
      flow={result.flow}
      query={query}
      summary={summary}
      canQuote={result.canQuote}
      canOrder={result.canOrder}
      canApprove={result.canApprove}
    />
  );
}
