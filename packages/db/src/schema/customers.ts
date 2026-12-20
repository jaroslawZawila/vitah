// Part of @repo/db/schema (../schema.ts re-exports it; drizzle-kit reads the tables from there).

import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { COLUMN_VALUES, oneOf } from "./checks";
import { tenants } from "./tenants";
import { users } from "./users";

// --- Ventas › Clientes ---
// The person (or company) buying the home: the record budgets, contracts and invoices name, kept by Administración
// (packages/core/src/customers.ts). Not a login: the client's app account is a `users` row, linked here when they
// have one. Numbered per tenant (CLI001 = 1), never reused; never deleted.
export const customers = pgTable(
  "customers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    // A person's first name, or a company's name (then no surnames).
    firstName: text("first_name").notNull(),
    surnames: text("surnames"),
    // NIF, NIE or CIF, as typed (upper case, no spaces).
    taxId: text("tax_id"),
    email: text("email"),
    phone: text("phone"),
    // The billing address.
    address: text("address"),
    postalCode: text("postal_code"),
    city: text("city"),
    province: text("province"),
    // Their app account (role client), if they have one.
    userId: text("user_id").references(() => users.id, {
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
    tenantIdUnique: unique("customers_id_tenant_id_unique").on(
      table.id,
      table.tenantId,
    ),
    tenantNumberUnique: unique("customers_tenant_number_unique").on(
      table.tenantId,
      table.number,
    ),
    userUnique: unique("customers_user_unique").on(table.userId),
    numberCheck: check("customers_number_check", sql`${table.number} >= 1`),
  }),
);

// The PDFs with the customer's details (an ID card, a reservation form…), as uploaded: none replaced nor deleted.
export const customerFiles = pgTable(
  "customer_files",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    customerId: text("customer_id").notNull(),
    filename: text("filename").notNull(),
    pathname: text("pathname").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    uploadedById: text("uploaded_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    customerIdx: index("customer_files_customer_idx").on(table.customerId),
    customerFk: foreignKey({
      name: "customer_files_customer_id_tenant_fk",
      columns: [table.tenantId, table.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete("cascade"),
    sizeCheck: check("customer_files_size_check", sql`${table.sizeBytes} >= 0`),
  }),
);

// The customer's history: created, each change (field by field, before and after), each file, an app account linked.
// Append-only.
export const customerEvents = pgTable(
  "customer_events",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    customerId: text("customer_id").notNull(),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action")
      .$type<(typeof COLUMN_VALUES.customerEventAction)[number]>()
      .notNull(),
    detail: jsonb("detail")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  },
  (table) => ({
    customerIdx: index("customer_events_customer_idx").on(table.customerId),
    customerFk: foreignKey({
      name: "customer_events_customer_id_tenant_fk",
      columns: [table.tenantId, table.customerId],
      foreignColumns: [customers.tenantId, customers.id],
    }).onDelete("cascade"),
    actionCheck: oneOf(
      "customer_events_action_check",
      table.action,
      COLUMN_VALUES.customerEventAction,
    ),
  }),
);
