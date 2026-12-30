// Part of @repo/db/schema (../schema.ts re-exports it; drizzle-kit reads the tables from there).

import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { tenants } from "./tenants";
import { underProject } from "./under-project";
import { users } from "./users";

// Each time an admin downloaded a whole project (packages/core/src/project-export.ts): who, when and which part. The
// download holds the client's and the workers' personal data, so it leaves a trace. Append-only; nothing of the
// download itself is kept.
export const projectExports = pgTable(
  "project_exports",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    // A big project is downloaded in parts: this one, of how many.
    part: integer("part").notNull(),
    parts: integer("parts").notNull(),
    includesDeleted: boolean("includes_deleted").notNull(),
    // The part's files and what they add up to.
    files: integer("files").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    projectIdx: index("project_exports_project_idx").on(table.projectId, table.createdAt),
    projectFk: underProject("project_exports_project_id_tenant_fk", table),
    partCheck: check(
      "project_exports_part_check",
      sql`${table.part} between 1 and ${table.parts} and ${table.files} >= 0 and ${table.sizeBytes} >= 0`,
    ),
  }),
);
