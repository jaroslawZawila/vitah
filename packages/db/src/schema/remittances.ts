// Part of @repo/db/schema (../schema.ts re-exports it; drizzle-kit reads the tables from there).

import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { COLUMN_VALUES, oneOf } from "./checks";
import { purchaseInvoices, purchasePayments } from "./purchase-invoices";
import { subcontractors } from "./subcontractors";
import { tenants } from "./tenants";
import { users } from "./users";

export type RemittanceLineStatus = (typeof COLUMN_VALUES.remittanceLineStatus)[number];

// A supplier's bank account (Word §2.4): entered by Administración, used in a remittance only once a person has
// verified it independently. A change is a new row; the one before is superseded, never edited or deleted.
export const supplierBankAccounts = pgTable(
  "supplier_bank_accounts",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    subcontractorId: text("subcontractor_id").notNull(),
    // Upper case, without spaces.
    iban: text("iban").notNull(),
    holder: text("holder").notNull(),
    createdById: text("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
    // Checked by another channel than the one the change came by: how, by whom, when.
    verifiedAt: timestamp("verified_at", { mode: "date" }),
    verifiedById: text("verified_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    verificationNote: text("verification_note"),
    // Replaced by a newer account.
    supersededAt: timestamp("superseded_at", { mode: "date" }),
  },
  (table) => ({
    subcontractorIdx: index("supplier_bank_accounts_subcontractor_idx").on(table.subcontractorId),
    tenantIdUnique: unique("supplier_bank_accounts_id_tenant_id_unique").on(table.id, table.tenantId),
    // One current account per supplier.
    currentUnique: uniqueIndex("supplier_bank_accounts_current_unique")
      .on(table.subcontractorId)
      .where(sql`${table.supersededAt} is null`),
    subcontractorFk: foreignKey({
      name: "supplier_bank_accounts_subcontractor_id_tenant_fk",
      columns: [table.tenantId, table.subcontractorId],
      foreignColumns: [subcontractors.tenantId, subcontractors.id],
    }),
    ibanCheck: check("supplier_bank_accounts_iban_check", sql`${table.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
    verifiedCheck: check(
      "supplier_bank_accounts_verified_check",
      sql`(${table.verifiedAt} is null) = (${table.verifiedById} is null)`,
    ),
  }),
);

// A SEPA transfer remittance (Word §2.3): a file Vitah prepares for the bank, numbered per tenant (REM-2026-001 by
// its year and number). Preparing it pays nothing: each transfer is confirmed afterwards, once the bank executed it.
export const paymentRemittances = pgTable(
  "payment_remittances",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    requestedOn: date("requested_on", { mode: "string" }).notNull(),
    debtorName: text("debtor_name").notNull(),
    debtorIban: text("debtor_iban").notNull(),
    // The XML (pain.001), in the private Blob store.
    pathname: text("pathname").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    createdById: text("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    tenantNumberUnique: unique("payment_remittances_tenant_number_unique").on(table.tenantId, table.number),
    tenantIdUnique: unique("payment_remittances_id_tenant_id_unique").on(table.id, table.tenantId),
    numberCheck: check("payment_remittances_number_check", sql`${table.number} >= 1 and ${table.sizeBytes} >= 0`),
  }),
);

// One transfer of a remittance: an approved invoice, what was asked to pay of it and to which account, as they were
// then; pending until Administración confirms the bank executed it (it then records the payment) or rejected it.
export const paymentRemittanceLines = pgTable(
  "payment_remittance_lines",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    remittanceId: text("remittance_id").notNull(),
    invoiceId: text("invoice_id").notNull(),
    bankAccountId: text("bank_account_id").notNull(),
    creditorName: text("creditor_name").notNull(),
    iban: text("iban").notNull(),
    amountCents: integer("amount_cents").notNull(),
    concept: text("concept").notNull(),
    status: text("status").$type<RemittanceLineStatus>().default("pending").notNull(),
    // The payment recorded when the bank executed it.
    paymentId: text("payment_id").references(() => purchasePayments.id, {
      onDelete: "set null",
    }),
    resultNote: text("result_note"),
    resolvedById: text("resolved_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { mode: "date" }),
  },
  (table) => ({
    remittanceIdx: index("payment_remittance_lines_remittance_idx").on(table.remittanceId),
    // An invoice is in one pending transfer at most.
    pendingInvoiceUnique: uniqueIndex("payment_remittance_lines_pending_invoice_unique")
      .on(table.invoiceId)
      .where(sql`${table.status} = 'pending'`),
    remittanceFk: foreignKey({
      name: "payment_remittance_lines_remittance_id_tenant_fk",
      columns: [table.tenantId, table.remittanceId],
      foreignColumns: [paymentRemittances.tenantId, paymentRemittances.id],
    }),
    invoiceFk: foreignKey({
      name: "payment_remittance_lines_invoice_id_tenant_fk",
      columns: [table.tenantId, table.invoiceId],
      foreignColumns: [purchaseInvoices.tenantId, purchaseInvoices.id],
    }),
    accountFk: foreignKey({
      name: "payment_remittance_lines_bank_account_id_tenant_fk",
      columns: [table.tenantId, table.bankAccountId],
      foreignColumns: [supplierBankAccounts.tenantId, supplierBankAccounts.id],
    }),
    statusCheck: oneOf("payment_remittance_lines_status_check", table.status, COLUMN_VALUES.remittanceLineStatus),
    amountCheck: check("payment_remittance_lines_amount_check", sql`${table.amountCents} > 0`),
  }),
);
