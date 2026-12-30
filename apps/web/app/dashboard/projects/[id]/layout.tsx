import { getTranslations } from "next-intl/server";
import ClientMessages from "@/i18n/ClientMessages";
import { cn } from "@/lib/utils";
import { getObras } from "../../../actions/projects";
import { backLinkClass } from "../../components/back-link-class";
import ProjectsBackLink from "../components/ProjectsBackLink";
import ProjectStrip from "./components/ProjectStrip";

/**
 * Shared by the project's tabs (General, Presupuesto, Obra, Compras, Ventas, Documentos, Garantía) in the sidebar: the
 * way back to the list and the strip that says which project this is, once for every tab.
 */
export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const [{ id }, t, obras] = await Promise.all([params, getTranslations("projectDetailPage"), getObras()]);

  return (
    <ClientMessages scope="dashboard/projects/[id]">
      {/* Below `lg` it is the arrow before the project's tabs in the top bar (Sidebar). */}
      <ProjectsBackLink
        label={t("backToProjects")}
        className={cn(backLinkClass, "max-lg:hidden")}
      />
      <ProjectStrip projectId={id} options={obras} />
      {children}
    </ClientMessages>
  );
}
