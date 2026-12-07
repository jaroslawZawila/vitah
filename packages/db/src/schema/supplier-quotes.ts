// Part of @repo/db/schema (../schema.ts re-exports it; drizzle-kit reads the tables from there).

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { COLUMN_VALUES, oneOf } from "./checks";
import { type PurchaseOrderKind, purchaseOrders } from "./purchasing";
import { subcontractors } from "./subcontractors";
import { tenants } from "./tenants";
import { underProject } from "./under-project";
import { users } from "./users";

export type SupplierQuoteStatus = (typeof COLUMN_VALUES.supplierQuoteStatus)[number];
export type SupplierOfferStatus = (typeof COLUMN_VALUES.supplierOfferStatus)[number];
export type SupplierQuoteFileKind = (typeof COLUMN_VALUES.supplierQuoteFileKind)[number];

// Compras › Solicitudes de oferta (Word §2.1): Administración asks ONE registered supplier for an offer on a
// subject of an obra (EST · Estructura LSF), with the PDF and the e-mails kept in the request's own folder. No
// answer date. Saved without a PDF or without an e-mail only on an explicit "save anyway", which leaves a flag.
export const supplierQuotes = pgTable(
  "supplier_quotes",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    // The subject's code (EST) and what it is (Estructura LSF): the first part of its offers' codes.
    subjectCode: text("subject_code").notNull(),
    subject: text("subject").notNull(),
    // What the order made from its offer will be.
    kind: text("kind").$type<PurchaseOrderKind>().notNull(),
    subcontractorId: text("subcontractor_id").notNull(),
    requestedOn: date("requested_on", { mode: "string" }).notNull(),
    status: text("status").$type<SupplierQuoteStatus>().default("pending").notNull(),
    // Saved without a PDF or without an e-mail, confirmed by the user.
    incompleteDocs: boolean("incomplete_docs").default(false).notNull(),
    notes: text("notes"),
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
    tenantProjectIdx: index("supplier_quotes_tenant_project_idx").on(table.tenantId, table.projectId),
    tenantIdUnique: unique("supplier_quotes_id_tenant_id_unique").on(table.id, table.tenantId),
    projectFk: underProject("supplier_quotes_project_id_tenant_fk", table),
    subcontractorFk: foreignKey({
      name: "supplier_quotes_subcontractor_id_tenant_fk",
      columns: [table.tenantId, table.subcontractorId],
      foreignColumns: [subcontractors.tenantId, subcontractors.id],
    }),
    kindCheck: oneOf("supplier_quotes_kind_check", table.kind, COLUMN_VALUES.purchaseKind),
    statusCheck: oneOf("supplier_quotes_status_check", table.status, COLUMN_VALUES.supplierQuoteStatus),
    subjectCodeCheck: check("supplier_quotes_subject_code_check", sql`${table.subjectCode} ~ '^[A-Z0-9]{2,8}$'`),
  }),
);

// An offer received for a request: coded SUBJECT-SUPPLIER-NNN (EST-PRV025-003), NNN numbered per obra whatever the
// subject or supplier and never reused (rows are never deleted: a cancelled offer keeps its number). Its amount
// is split across the obra's budget lines (by lineage). The técnico approves one in Proyectos › Compras, which
// makes its order; approving one never rejects the others.
export const supplierOffers = pgTable(
  "supplier_offers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectId: text("project_id").notNull(),
    quoteId: text("quote_id").notNull(),
    sequence: integer("sequence").notNull(),
    code: text("code").notNull(),
    receivedOn: date("received_on", { mode: "string" }).notNull(),
    status: text("status").$type<SupplierOfferStatus>().default("received").notNull(),
    notes: text("notes"),
    approvedById: text("approved_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { mode: "date" }),
    // The order its approval made.
    orderId: text("order_id").references(() => purchaseOrders.id, {
      onDelete: "set null",
    }),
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
    projectSequenceUnique: unique("supplier_offers_project_sequence_unique").on(table.projectId, table.sequence),
    tenantIdUnique: unique("supplier_offers_id_tenant_id_unique").on(table.id, table.tenantId),
    quoteIdx: index("supplier_offers_quote_idx").on(table.quoteId),
    orderUnique: uniqueIndex("supplier_offers_order_unique")
      .on(table.orderId)
      .where(sql`${table.orderId} is not null`),
    projectFk: underProject("supplier_offers_project_id_tenant_fk", table),
    quoteFk: foreignKey({
      name: "supplier_offers_quote_id_tenant_fk",
      columns: [table.tenantId, table.quoteId],
      foreignColumns: [supplierQuotes.tenantId, supplierQuotes.id],
    }),
    statusCheck: oneOf("supplier_offers_status_check", table.status, COLUMN_VALUES.supplierOfferStatus),
    sequenceCheck: check("supplier_offers_sequence_check", sql`${table.sequence} >= 1`),
  }),
);

// The budget lines (by lineage) an offer covers, with the part of its amount each takes (without VAT).
export const supplierOfferLines = pgTable(
  "supplier_offer_lines",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    offerId: text("offer_id").notNull(),
    lineageId: text("lineage_id").notNull(),
    chapterCode: text("chapter_code").notNull(),
    amountCents: integer("amount_cents").notNull(),
  },
  (table) => ({
    offerLineageUnique: unique("supplier_offer_lines_offer_lineage_unique").on(table.offerId, table.lineageId),
    offerFk: foreignKey({
      name: "supplier_offer_lines_offer_id_tenant_fk",
      columns: [table.tenantId, table.offerId],
      foreignColumns: [supplierOffers.tenantId, supplierOffers.id],
    }).onDelete("cascade"),
    amountCheck: check("supplier_offer_lines_amount_cents_check", sql`${table.amountCents} > 0`),
  }),
);

// The request's folder: PDFs and e-mails (.eml / .msg), of the request or of one of its offers. Never deleted nor
// replaced: a new file is a new row (private Blob store, served only through the API).
export const supplierQuoteFiles = pgTable(
  "supplier_quote_files",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    quoteId: text("quote_id").notNull(),
    // The offer it came with, or null for the request's own.
    offerId: text("offer_id"),
    kind: text("kind").$type<SupplierQuoteFileKind>().notNull(),
    filename: text("filename").notNull(),
    pathname: text("pathname").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    uploadedById: text("uploaded_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    quoteIdx: index("supplier_quote_files_quote_idx").on(table.quoteId),
    // The AI review's queue (the tenant's files of the last day) and an offer's warnings (its files).
    tenantCreatedIdx: index("supplier_quote_files_tenant_created_idx").on(table.tenantId, table.createdAt),
    offerIdx: index("supplier_quote_files_offer_idx").on(table.offerId),
    // The key a check of the file (purchase_document_checks) points to.
    tenantIdUnique: unique("supplier_quote_files_id_tenant_id_unique").on(table.id, table.tenantId),
    quoteFk: foreignKey({
      name: "supplier_quote_files_quote_id_tenant_fk",
      columns: [table.tenantId, table.quoteId],
      foreignColumns: [supplierQuotes.tenantId, supplierQuotes.id],
    }),
    offerFk: foreignKey({
      name: "supplier_quote_files_offer_id_tenant_fk",
      columns: [table.tenantId, table.offerId],
      foreignColumns: [supplierOffers.tenantId, supplierOffers.id],
    }),
    kindCheck: oneOf("supplier_quote_files_kind_check", table.kind, COLUMN_VALUES.supplierQuoteFileKind),
    sizeCheck: check("supplier_quote_files_size_check", sql`${table.sizeBytes} >= 0`),
  }),
);

// Every change to a request or its offers: created, file added, offer registered, approved, cancelled, reopened.
export const supplierQuoteEvents = pgTable(
  "supplier_quote_events",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    quoteId: text("quote_id").notNull(),
    offerId: text("offer_id"),
    action: text("action").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().default({}).notNull(),
    note: text("note"),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    quoteCreatedIdx: index("supplier_quote_events_quote_created_idx").on(table.quoteId, table.createdAt),
    quoteFk: foreignKey({
      name: "supplier_quote_events_quote_id_tenant_fk",
      columns: [table.tenantId, table.quoteId],
      foreignColumns: [supplierQuotes.tenantId, supplierQuotes.id],
    }),
  }),
);
