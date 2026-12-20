// Part of @repo/db/schema (../schema.ts re-exports it; drizzle-kit reads the tables from there).

import { sql } from "drizzle-orm";
import { boolean, check, date, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { basisPoints } from "./checks";
import { projectPhotos } from "./project-files";
import { tenants } from "./tenants";
import { users } from "./users";
import { underProject } from "./under-project";

// --- Obra: payment milestones (hitos H0–H9) ---
// Per project, not per revision: amounts are % × the accepted revision's total.

export const obraHitos = pgTable(
  "obra_hitos",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    // "H4".
    code: text("code").notNull(),
    name: text("name").notNull(),
    // Share of the price in basis points: 13 % = 1300.
    pctBp: integer("pct_bp").notNull(),
    // "Alcance / contenido" and "Momento de facturación".
    scope: text("scope").notNull(),
    billingMoment: text("billing_moment").notNull(),
    // Invoiced when the contract is signed (H0, «Señal de reserva»): Ventas › Contratos confirming the signatures puts
    // it on the list to invoice.
    invoiceOnSigning: boolean("invoice_on_signing").default(false).notNull(),
    position: integer("position").notNull(),
    // The signed acta fotográfica de conformidad (PDF, private Blob store).
    actaSignedOn: date("acta_signed_on", { mode: "string" }),
    actaPathname: text("acta_pathname"),
    actaSizeBytes: integer("acta_size_bytes"),
    // The invoice (PDF).
    invoicedOn: date("invoiced_on", { mode: "string" }),
    invoicePathname: text("invoice_pathname"),
    invoiceSizeBytes: integer("invoice_size_bytes"),
    // The number Administración gave the invoice (its numbering is the company's and its gestoría's).
    invoiceNumber: text("invoice_number"),
    // Collected in full: the day of the payment that completed its price with VAT, and what its payments add up to
    // (`obra_hito_payments`, kept in step by core's hitos.ts); null while nothing or only part of it is collected.
    paidOn: date("paid_on", { mode: "string" }),
    paidAmountCents: integer("paid_amount_cents"),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    projectCodeUnique: unique("obra_hitos_project_code_unique").on(table.projectId, table.code),
    tenantIdUnique: unique("obra_hitos_id_tenant_id_unique").on(table.id, table.tenantId),
    // An invoice number is given once in the company.
    tenantInvoiceNumberUnique: uniqueIndex("obra_hitos_tenant_invoice_number_unique")
      .on(table.tenantId, table.invoiceNumber)
      .where(sql`${table.invoiceNumber} is not null`),
    projectFk: underProject("obra_hitos_project_id_tenant_fk", table),
    pctCheck: basisPoints("obra_hitos_pct_bp_check", table.pctBp),
    sizesCheck: check("obra_hitos_sizes_check", sql`${table.actaSizeBytes} >= 0 and ${table.invoiceSizeBytes} >= 0`),
    // A payment is a day and at least a cent, registered and cancelled together.
    paymentCheck: check(
      "obra_hitos_payment_check",
      sql`(${table.paidOn} is null) = (${table.paidAmountCents} is null) and ${table.paidAmountCents} > 0`,
    ),
  }),
);

// The budget chapters a hito closes, by chapter code (so it holds across
// revisions). A chapter belongs to at most one hito.
export const obraHitoChapters = pgTable(
  "obra_hito_chapters",
  {
    hitoId: text("hito_id").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    chapterCode: text("chapter_code").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.hitoId, table.chapterCode] }),
    projectChapterUnique: unique("obra_hito_chapters_project_chapter_unique").on(
      table.projectId,
      table.chapterCode,
    ),
    hitoFk: foreignKey({
      name: "obra_hito_chapters_hito_id_tenant_fk",
      columns: [table.tenantId, table.hitoId],
      foreignColumns: [obraHitos.tenantId, obraHitos.id],
    }).onDelete("cascade"),
    projectFk: underProject("obra_hito_chapters_project_id_tenant_fk", table),
  }),
);

// What else must be done before a hito's acta: tests, handover documents…
export const obraHitoChecks = pgTable(
  "obra_hito_checks",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    hitoId: text("hito_id").notNull(),
    label: text("label").notNull(),
    done: boolean("done").default(false).notNull(),
    position: integer("position").notNull(),
  },
  (table) => ({
    hitoIdx: index("obra_hito_checks_hito_idx").on(table.hitoId),
    hitoFk: foreignKey({
      name: "obra_hito_checks_hito_id_tenant_fk",
      columns: [table.tenantId, table.hitoId],
      foreignColumns: [obraHitos.tenantId, obraHitos.id],
    }).onDelete("cascade"),
  }),
);

// Project photos picked for a hito's acta fotográfica.
export const obraHitoPhotos = pgTable(
  "obra_hito_photos",
  {
    hitoId: text("hito_id").notNull(),
    photoId: text("photo_id").notNull(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.hitoId, table.photoId] }),
    hitoFk: foreignKey({
      name: "obra_hito_photos_hito_id_tenant_fk",
      columns: [table.tenantId, table.hitoId],
      foreignColumns: [obraHitos.tenantId, obraHitos.id],
    }).onDelete("cascade"),
    photoFk: foreignKey({
      name: "obra_hito_photos_photo_id_tenant_fk",
      columns: [table.tenantId, table.photoId],
      foreignColumns: [projectPhotos.tenantId, projectPhotos.id],
    }).onDelete("cascade"),
  }),
);

// Each collection received for a hito (Ventas): its day, amount (with VAT) and proof. Partial ones add up; the hito
// is «Pago realizado» once they reach its price with VAT. A payment registered by mistake is cancelled, never
// deleted: its row stays, with when and who.
export const obraHitoPayments = pgTable(
  "obra_hito_payments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    hitoId: text("hito_id").notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    // The proof (PDF or image, private Blob store); optional.
    proofFilename: text("proof_filename"),
    proofPathname: text("proof_pathname"),
    proofContentType: text("proof_content_type"),
    proofSizeBytes: integer("proof_size_bytes"),
    note: text("note"),
    createdById: text("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    cancelledAt: timestamp("cancelled_at", { mode: "date" }),
    cancelledById: text("cancelled_by_id").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => ({
    hitoIdx: index("obra_hito_payments_hito_idx").on(table.hitoId),
    // A project's hitos read their payments' sums by project (obra-data.ts › loadHitoRows).
    projectIdx: index("obra_hito_payments_project_idx").on(table.projectId),
    projectFk: underProject("obra_hito_payments_project_id_tenant_fk", table),
    hitoFk: foreignKey({
      name: "obra_hito_payments_hito_id_tenant_fk",
      columns: [table.tenantId, table.hitoId],
      foreignColumns: [obraHitos.tenantId, obraHitos.id],
    }).onDelete("cascade"),
    amountCheck: check("obra_hito_payments_amount_check", sql`${table.amountCents} > 0`),
    proofCheck: check(
      "obra_hito_payments_proof_check",
      sql`(${table.proofPathname} is null) = (${table.proofSizeBytes} is null) and ${table.proofSizeBytes} >= 0`,
    ),
    cancelledCheck: check(
      "obra_hito_payments_cancelled_check",
      sql`${table.cancelledById} is null or ${table.cancelledAt} is not null`,
    ),
  }),
);
