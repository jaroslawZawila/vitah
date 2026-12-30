import { PROJECT_TABS } from "../../../components/place";
import { BUDGET_TABS, TAB_PATH } from "./budget/links";
import { OBRA_TABS, obraHref } from "./construction/links";
import { offersViewHref, purchasesHref } from "./purchasing/links";

/**
 * Where another project opens from a project's page: on the same tab, and on the same page of it when every project
 * has it (Obra › Costes, Presupuesto › Partidas, the offers to approve). A record (an order, a hito, a chapter) is
 * only of its own project, so its list is opened instead.
 */
export function sameTabHref(pathname: string, view: string | null, projectId: string): string {
  // /dashboard/projects/<id>/<tab>/<page>…
  const [, , , tab, page] = pathname.split("/").filter(Boolean);
  const base = `/dashboard/projects/${projectId}`;
  if (!tab) return base;
  if (tab === "compras") return view === "ofertas" && !page ? offersViewHref(projectId) : purchasesHref(projectId);
  if (tab === "budget") {
    const same = BUDGET_TABS.find((key) => TAB_PATH[key] === `/${page}`);
    return `${base}/budget${same ? TAB_PATH[same] : ""}`;
  }
  if (tab === "obra") {
    // A chapter's page is under Planificación, at its old address.
    if (page === "avance") return obraHref(projectId, "planning");
    const same = page ? OBRA_TABS.find((key) => obraHref(projectId, key) === `${base}/obra/${page}`) : undefined;
    return obraHref(projectId, same);
  }
  return PROJECT_TABS.some((t) => t.path === `/${tab}`) ? `${base}/${tab}` : base;
}
