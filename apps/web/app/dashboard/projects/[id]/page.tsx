import { Suspense } from "react";
import { canAdminister, canEdit } from "@repo/core";
import { requireSession } from "@/lib/access";
import { getSiteManager } from "../../../actions/contact";
import { getProjectObra } from "../../../actions/obra";
import { getCustomerOptions } from "../../../actions/customers";
import { getProjectExport } from "../../../actions/project-export";
import { getProject } from "../../../actions/projects";
import CustomerCard from "./components/CustomerCard";
import ProjectExportCard from "./components/ProjectExportCard";
import ProjectHeader from "./components/ProjectHeader";
import SiteManagerCard from "./components/SiteManagerCard";
import ProjectStages from "./ProjectStages";

/** Its size takes reading what names every file of the project: the rest of the page doesn't wait for it. */
async function ProjectExport({ projectId }: { projectId: string }) {
  const info = await getProjectExport(projectId);
  return info && <ProjectExportCard projectId={projectId} info={info} />;
}

/**
 * The project's "General" tab: its details, its stage in the process, its site
 * manager (the client's app shows them on Contacto) and its customer (Ventas › Clientes), whose app account sees it.
 * At the foot, an admin downloads the whole project.
 */
export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // A project that isn't there is "No encontrado" (`getProject`); signed out, the login page.
  const [project, ctx, obra] = await Promise.all([getProject(id), requireSession(), getProjectObra(id)]);

  const isAdmin = ctx.role === "admin";
  const editor = canEdit(ctx.role);
  const [customers, siteManager] = await Promise.all([
    getCustomerOptions(),
    // Admins and managers pick the site manager; viewers don't see the card.
    editor ? getSiteManager(id) : null,
  ]);

  return (
    <>
      <ProjectHeader
        project={project}
        canEdit={editor}
        canDelete={isAdmin}
      />
      {obra && <ProjectStages projectId={project.id} obra={obra.obra} canManage={obra.canManage} />}
      {siteManager && <SiteManagerCard projectId={project.id} data={siteManager} />}
      <CustomerCard
        projectId={project.id}
        customerId={project.customerId}
        appClient={project.client}
        options={customers}
        canEdit={canAdminister(ctx.role)}
      />
      {isAdmin && (
        <Suspense fallback={null}>
          <ProjectExport projectId={project.id} />
        </Suspense>
      )}
    </>
  );
}
