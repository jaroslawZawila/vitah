import { canAdminister, canEdit } from "@repo/core";
import { requireSession } from "@/lib/access";
import { getSiteManager } from "../../../actions/contact";
import { getProjectObra } from "../../../actions/obra";
import { getCustomerOptions } from "../../../actions/customers";
import { getProject } from "../../../actions/projects";
import CustomerTile from "./components/CustomerTile";
import ProjectHeader from "./components/ProjectHeader";
import SiteManagerTile from "./components/SiteManagerTile";
import ProjectStages from "./ProjectStages";

/**
 * The project's "General" tab: its details (an admin also downloads or deletes the project there), its customer
 * (Ventas › Clientes), whose app account sees it, its site manager (the client's app shows them on Contacto) and its
 * stage in the process.
 */
export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // A project that isn't there is "No encontrado" (`getProject`); signed out, the login page.
  const [project, ctx, obra] = await Promise.all([getProject(id), requireSession(), getProjectObra(id)]);

  const editor = canEdit(ctx.role);
  const [customers, siteManager] = await Promise.all([
    getCustomerOptions(),
    // Admins and managers pick the site manager; viewers don't see the tile.
    editor ? getSiteManager(id) : null,
  ]);

  return (
    <>
      <ProjectHeader
        project={project}
        canEdit={editor}
        isAdmin={ctx.role === "admin"}
      />
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
        <CustomerTile
          projectId={project.id}
          customerId={project.customerId}
          inApp={project.client !== null}
          options={customers}
          canEdit={canAdminister(ctx.role)}
        />
        {siteManager && <SiteManagerTile projectId={project.id} data={siteManager} />}
      </div>
      {obra && <ProjectStages projectId={project.id} obra={obra.obra} canManage={obra.canManage} />}
    </>
  );
}
