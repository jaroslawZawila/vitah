import { notFound, redirect } from "next/navigation";
import { lastPageUrl, param, type SearchParams } from "../../../../../lib/list-query";
import { getProjects } from "../../../../actions/projects";
import { getPurchaseFlow } from "../../../../actions/purchase-flow";
import { getProjectPurchaseLines } from "../../../../actions/purchasing";
import { getProjectOffers } from "../../../../actions/supplier-quotes";
import ComprasScreen from "../../../compras/ComprasScreen";
import { flowPage, parseFlowQuery } from "../../../compras/list-query";
import { toObraOptions } from "../../components/obra-options";
import { StageEyebrow } from "../components/construction/ObraFrame";
import { flowViewHref, purchasesHref } from "../components/purchasing/links";
import { loadHeader } from "../obra/load";
import ComprasObraBar from "./ComprasObraBar";
import ProjectOffersScreen from "./ProjectOffersScreen";
import PurchaseLinesScreen from "./PurchaseLinesScreen";

/** The views the tab had before its one list (CV-02): the orders and the old internal requests. */
const OLD_VIEWS = ["pedidos", "solicitudes"];

/**
 * The project's "Compras" tab: by budget line (what is contracted, invoiced and paid of each), or with
 * `?vista=compras` its purchases in one list, each at its stage (`?etapa=&proveedor=&tipo=&retraso=1&q=&page=`,
 * as the rail's Compras). `?vista=ofertas` is where the técnico compares the offers received by chapter and
 * approves one, reached from the list. The old `?vista=pedidos` and `?vista=solicitudes` open the list.
 */
export default async function ProjectPurchasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const vista = param(search, "vista") || undefined;
  if (vista && OLD_VIEWS.includes(vista)) redirect(flowViewHref(id));
  // The obra picker on top: another obra opens on the same view.
  const [options, view] = await Promise.all([getProjects().then(toObraOptions), purchasesView(id, vista, search)]);
  return (
    <>
      <ComprasObraBar projectId={id} options={options} vista={vista} />
      {view}
    </>
  );
}

/** The view asked for: by line (default), the one list or the offers to approve. */
async function purchasesView(id: string, vista: string | undefined, search: SearchParams) {
  const header = loadHeader(id);
  if (vista === "compras") {
    // The project's own obra, whatever the URL says.
    const query = { ...parseFlowQuery(search), projectId: id };
    const [{ ref, stage }, result] = await Promise.all([header, getPurchaseFlow(flowPage(query))]);
    if (!result) notFound();
    const last = lastPageUrl(purchasesHref(id), search, result.flow.paging);
    if (last) redirect(last);
    return (
      <ComprasScreen
        flow={result.flow}
        query={query}
        project={{ id, eyebrow: <StageEyebrow label={ref} stage={stage} /> }}
        canQuote={result.canQuote}
        canOrder={result.canOrder}
        canApprove={result.canApprove}
      />
    );
  }
  if (vista === "ofertas") {
    const [{ ref, stage, openIssues }, result] = await Promise.all([header, getProjectOffers(id)]);
    if (!result) notFound();
    return <ProjectOffersScreen projectId={id} header={{ ref, stage, openIssues }} offers={result.offers} canApprove={result.canApprove} />;
  }
  const [{ ref, stage, openIssues }, result] = await Promise.all([header, getProjectPurchaseLines(id)]);
  if (!result) notFound();
  return <PurchaseLinesScreen projectId={id} header={{ ref, stage, openIssues }} lines={result.lines} canManage={result.canManage} />;
}
