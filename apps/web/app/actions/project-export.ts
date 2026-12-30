"use server";

// Thin portal adapter over @repo/core (packages/core/src/project-export.ts). The
// download itself is GET /api/v1/projects/:id/export, a plain link.

import { projectExportService as svc } from "@repo/core";
import { read } from "./run";

/** What downloading the project would hold, for the card on its General tab (admins only). */
export async function getProjectExport(projectId: string) {
  return (await read((ctx) => svc.getExportInfo(ctx, projectId)))?.data ?? null;
}
