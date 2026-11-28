// Part of @repo/db/schema (../schema.ts re-exports it; drizzle-kit reads the tables from there).

import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";
import { budgetRevisions } from "./budget";
import { COLUMN_VALUES, oneOf } from "./checks";
import { tenants } from "./tenants";
import { underProject } from "./under-project";
import { users } from "./users";

export type SalesContractStatus = (typeof COLUMN_VALUES.salesContractStatus)[number];
export type SalesContractFileKind = (typeof COLUMN_VALUES.salesContractFileKind)[number];

// Ventas › Contratos (Word §3.2): the contract with the client, generated from the revision the técnico marked as
// accepted (one contract per accepted revision). «Pendiente de generar» is an obra with an accepted revision and no
// contract yet; «Pendiente de firma» until Administración confirms both signatures on the signed copy; «Firmado».
// A later revision never changes it: changes come as annexes.
export const salesContracts = pgTable(
  "sales_contracts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    // The accepted revision it was generated from (never deleted while it has a contract).
    revisionId: text("revision_id").notNull(),
    status: text("status").$type<SalesContractStatus>().default("pending_signature").notNull(),
    // What it was generated with, as it was then: the contract price without VAT.
    amountCents: integer("amount_cents").notNull(),
    signedCheckedById: text("signed_checked_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    signedCheckedAt: timestamp("signed_checked_at", { mode: "date" }),
    createdById: text("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    revisionUnique: unique("sales_contracts_revision_unique").on(table.revisionId),
    tenantIdUnique: unique("sales_contracts_id_tenant_id_unique").on(table.id, table.tenantId),
    projectIdx: index("sales_contracts_project_idx").on(table.projectId),
    projectFk: underProject("sales_contracts_project_id_tenant_fk", table),
    revisionFk: foreignKey({
      name: "sales_contracts_revision_id_tenant_fk",
      columns: [table.tenantId, table.revisionId],
      foreignColumns: [budgetRevisions.tenantId, budgetRevisions.id],
    }),
    statusCheck: oneOf("sales_contracts_status_check", table.status, COLUMN_VALUES.salesContractStatus),
    signedCheck: check(
      "sales_contracts_signed_check",
      sql`${table.status} <> 'signed' or (${table.signedCheckedAt} is not null)`,
    ),
  }),
);

// The contract's file: each Word version (generated, then corrected and uploaded again), the copy signed by both
// parties and the annexes. Never replaced nor deleted: the newest Word is the current one.
export const salesContractFiles = pgTable(
  "sales_contract_files",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    contractId: text("contract_id").notNull(),
    kind: text("kind").$type<SalesContractFileKind>().notNull(),
    // Numbered per contract and kind (Word v1, v2…; annex 1, 2…).
    version: integer("version").notNull(),
    filename: text("filename").notNull(),
    pathname: text("pathname").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    note: text("note"),
    uploadedById: text("uploaded_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    contractKindVersionUnique: unique("sales_contract_files_contract_kind_version_unique").on(
      table.contractId,
      table.kind,
      table.version,
    ),
    contractFk: foreignKey({
      name: "sales_contract_files_contract_id_tenant_fk",
      columns: [table.tenantId, table.contractId],
      foreignColumns: [salesContracts.tenantId, salesContracts.id],
    }),
    kindCheck: oneOf("sales_contract_files_kind_check", table.kind, COLUMN_VALUES.salesContractFileKind),
    sizeCheck: check("sales_contract_files_size_check", sql`${table.sizeBytes} >= 0 and ${table.version} >= 1`),
  }),
);
