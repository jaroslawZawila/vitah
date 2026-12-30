import { cache } from "react";
import { notFound } from "next/navigation";
import type { ConstructionControl } from "@repo/core/contract";
import { getConstructionControl, getConstructionHeader } from "../../../../actions/construction";
import type { ObraHeader } from "../components/construction/ObraFrame";

// Shared by the Obra pages (server only): every page's tabs count the
// project's open issues, which the control has.

/** The project's construction control, once per request; "No encontrado" when it can't be read. */
export const loadControl = cache(async (projectId: string) => {
  const result = await getConstructionControl(projectId);
  if (!result) notFound();
  return result;
});

/** Just the header and the chapters to pick from: for the pages that don't show the control. */
export const loadHeader = cache(async (projectId: string) => {
  const result = await getConstructionHeader(projectId);
  if (!result) notFound();
  return result.header;
});

export const headerOf = (control: ConstructionControl): ObraHeader => ({
  openIssues: control.issues.length,
});
