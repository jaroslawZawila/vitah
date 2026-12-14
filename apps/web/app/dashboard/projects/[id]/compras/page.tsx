import { notFound, redirect } from "next/navigation";
import { hrefWithQuery, lastPageUrl, param, type SearchParams } from "../../../../../lib/list-query";
import { getProjects } from "../../../../actions/projects";
import { getPurchaseFlow } from "../../../../actions/purchase-flow";
import { getProjectPurchaseFigures } from "../../../../actions/purchasing";
import { getProjectOffers } from "../../../../actions/supplier-quotes";
import ComprasScreen from "../../../compras/ComprasScreen";
import { flowPage, parseFlowQuery } from "../../../compras/list-query";
import { toObraOptions } from "../../components/obra-options";
import { StageEyebrow } from "../components/construction/ObraFrame";
import { purchasesHref } from "../components/purchasing/links";
import { DueBanner, ProjectFigures } from "../components/purchasing/ProjectKpis";
import { loadHeader } from "../obra/load";
import ComprasObraBar from "./ComprasObraBar";
import ProjectOffersScreen from "./ProjectOffersScreen";

/** The views the tab had before its one list (CV-02): the orders and the old internal requests. */
const OLD_VIEWS = ["pedidos", "solicitudes"];

/**
 * The project's "Compras" tab: this obra's purchases in one list, each at its stage
 * (`?etapa=&proveedor=&tipo=&retraso=1&q=&page=`, as the rail's Compras), under the obra's purchasing figures.
 * Nothing is created here: a request for an offer begins in the rail's Compras. `?vista=ofertas` is where the
 * técnico compares the offers received by chapter and approves one, reached from the list. The list's old address
 * (`?vista=compras`) comes here with its filters, and so do the old `?vista=pedidos` and `?vista=solicitudes`,
 * without theirs. The view by budget line is gone: what each line cost and was contracted for is on Obra › Costes.
 */
export default async function ProjectPurchasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const vista = param(search, "vista");
  if (OLD_VIEWS.includes(vista)) redirect(purchasesHref(id));
  if (vista === "compras") {
    const filters = Object.fromEntries(Object.entries(search).filter(([name]) => name !== "vista"));
    redirect(hrefWithQuery(purchasesHref(id), filters));
  }
  const offers = vista === "ofertas";
  // The obra picker on top: another obra opens on the same view.
  const [options, view] = await Promise.all([getProjects().then(toObraOptions), purchasesView(id, offers, search)]);
  return (
    <>
      <ComprasObraBar projectId={id} options={options} offers={offers} />
      {view}
    </>
  );
}

/** The view asked for: the one list, or the offers to approve. */
async function purchasesView(id: string, offers: boolean, search: SearchParams) {
  const header = loadHeader(id);
  if (offers) {
    const [{ ref, stage, openIssues }, result] = await Promise.all([header, getProjectOffers(id)]);
    if (!result) notFound();
    return <ProjectOffersScreen projectId={id} header={{ ref, stage, openIssues }} offers={result.offers} canApprove={result.canApprove} />;
  }
  // The project's own obra, whatever the URL says.
  const query = { ...parseFlowQuery(search), projectId: id };
  const [{ ref, stage }, result, figures] = await Promise.all([header, getPurchaseFlow(flowPage(query)), getProjectPurchaseFigures(id)]);
  if (!result || !figures) notFound();
  const last = lastPageUrl(purchasesHref(id), search, result.flow.paging);
  if (last) redirect(last);
  return (
    <ComprasScreen
      flow={result.flow}
      query={query}
      project={{
        eyebrow: <StageEyebrow label={ref} stage={stage} />,
        figures: (
          <>
            <DueBanner invoices={figures.dueAlerts} />
            <ProjectFigures summary={figures.summary} />
          </>
        ),
      }}
      canQuote={false}
      canApprove={result.canApprove}
    />
  );
}
