// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

// ─── Downloading a whole project ─────────────────────────────────────────────

/** What a download holds: its files, their size and the size of each part it comes in (always one at least). */
export type ProjectExportSize = { files: number; sizeBytes: number; parts: { files: number; sizeBytes: number }[] };

/** What the General tab's card says before an admin downloads a project (./project-export). */
export type ProjectExportInfo = {
  size: ProjectExportSize;
  /** The same with the deleted records' files; null when the project has none. */
  withDeleted: ProjectExportSize | null;
  /** The last download of the project: when (ISO) and who. */
  last: { at: string; by: string | null } | null;
};
