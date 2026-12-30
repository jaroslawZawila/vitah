import { getTranslations } from "next-intl/server";
import ClientMessages from "@/i18n/ClientMessages";
import { cn } from "@/lib/utils";
import { getObraName } from "../../../actions/projects";
import { backLinkClass } from "../../components/back-link-class";
import ProjectsBackLink from "../components/ProjectsBackLink";
import ProjectName from "./components/ProjectName";

/**
 * Shared by the project's tabs (General, Presupuesto, Obra, Compras, Ventas, Documentos, Garantía) in the sidebar: the
 * way back to the list and, beside it, the line that says which project this is, once for every tab.
 */
export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, project] = await Promise.all([getTranslations("projectDetailPage"), getObraName(id)]);

  return (
    <ClientMessages scope="dashboard/projects/[id]">
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        {/* Below `lg` it is the arrow before the project's tabs in the top bar (Sidebar). */}
        <ProjectsBackLink label={t("backToProjects")} className={cn(backLinkClass, "max-lg:hidden")} />
        {/* None for a project that isn't there: its page says so. */}
        {project && <ProjectName project={project} />}
      </div>
      {children}
    </ClientMessages>
  );
}
