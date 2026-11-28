import { notFound } from "next/navigation";
import { getProjects } from "../../../../actions/projects";
import { getRequests } from "../../../../actions/purchase-requests";
import { getProjectPurchaseLines, getProjectPurchases } from "../../../../actions/purchasing";
import { getProjectOffers } from "../../../../actions/supplier-quotes";
import { toObraOptions } from "../../components/obra-options";
import { loadHeader } from "../obra/load";
import ComprasObraBar from "./ComprasObraBar";
import ProjectOffersScreen from "./ProjectOffersScreen";
import PurchaseLinesScreen from "./PurchaseLinesScreen";
import PurchasesScreen from "./PurchasesScreen";
import RequestsScreen from "./RequestsScreen";

/**
 * The project's "Compras" tab: by budget line (what is contracted, invoiced
 * and paid of each), with `?vista=ofertas` the offers received (the técnico approves one), with
 * `?vista=solicitudes` its purchase requests, or with
 * `?vista=pedidos` its orders of material and subcontracts.
 */
export default async function ProjectPurchasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ vista?: string }>;
}) {
  const [{ id }, { vista }] = await Promise.all([params, searchParams]);
  // The obra picker on top: another obra opens on the same view.
  const [options, view] = await Promise.all([getProjects().then(toObraOptions), purchasesView(id, vista)]);
  return (
    <>
      <ComprasObraBar projectId={id} options={options} vista={vista} />
      {view}
    </>
  );
}

/** The view asked for: by line (default), the offers, the requests or the orders. */
async function purchasesView(id: string, vista: string | undefined) {
  const header = loadHeader(id);
  if (vista === "ofertas") {
    const [{ ref, stage, openIssues }, result] = await Promise.all([
      header,
      getProjectOffers(id),
    ]);
    if (!result) notFound();
    return (
      <ProjectOffersScreen
        projectId={id}
        header={{ ref, stage, openIssues }}
        offers={result.offers}
        canApprove={result.canApprove}
      />
    );
  }
  if (vista === "solicitudes") {
    const [{ ref, stage, openIssues }, result] = await Promise.all([header, getRequests(id)]);
    if (!result) notFound();
    return <RequestsScreen projectId={id} header={{ ref, stage, openIssues }} requests={result.requests} canManage={result.canManage} />;
  }
  if (vista === "pedidos") {
    const [{ ref, stage, openIssues, chapters }, result] = await Promise.all([header, getProjectPurchases(id)]);
    if (!result) notFound();
    return (
      <PurchasesScreen
        projectId={id}
        header={{ ref, stage, openIssues }}
        chapters={chapters}
        purchases={result.purchases}
        canManage={result.canManage}
      />
    );
  }
  const [{ ref, stage, openIssues }, result] = await Promise.all([header, getProjectPurchaseLines(id)]);
  if (!result) notFound();
  return <PurchaseLinesScreen projectId={id} header={{ ref, stage, openIssues }} lines={result.lines} canManage={result.canManage} />;
}
