// Where the Obra tab's pages live (shared by server pages and client views).

/** The Obra tab's pages, in the order of its sub-navigation. */
export const OBRA_TABS = ["summary", "planning", "costs", "milestones", "issues", "photos"] as const;
export type ObraTab = (typeof OBRA_TABS)[number];

const TAB_PATH: Record<ObraTab, string> = {
  summary: "",
  planning: "/planificacion",
  costs: "/costes",
  milestones: "/hitos",
  issues: "/incidencias",
  photos: "/fotos",
};

export const obraHref = (projectId: string, tab: ObraTab = "summary") =>
  `/dashboard/projects/${projectId}/obra${TAB_PATH[tab]}`;

/** A chapter's page, under Planificación (at its old Avance address; codes are free text, so encoded). */
export const chapterHref = (projectId: string, code: string) =>
  `${obraHref(projectId)}/avance/${encodeURIComponent(code)}`;
