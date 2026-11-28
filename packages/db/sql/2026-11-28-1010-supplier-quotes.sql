-- Compras › Solicitudes de oferta (packages/core/src/supplier-quotes.ts): a request for an offer to one supplier,
-- the offers received for it (coded SUBJECT-PRVnnn-NNN, numbered per obra, never reused), the budget lines each
-- offer covers, the request's folder of PDFs and e-mails, and its history. Plus each supplier's code number
-- (PRV025), given the first time an offer of it is registered. Additive: new tables, and a nullable column the
-- previous deployment never reads. Safe to run twice.

-- The foreign keys lock tenants, projects, subcontractors, purchase_orders and users briefly.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "subcontractors" ADD COLUMN IF NOT EXISTS "supplier_number" integer;
DO $$ BEGIN
  ALTER TABLE "subcontractors" ADD CONSTRAINT "subcontractors_tenant_supplier_number_unique" UNIQUE ("tenant_id", "supplier_number");
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "supplier_quotes" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "project_id" text NOT NULL,
  "subject_code" text NOT NULL,
  "subject" text NOT NULL,
  "kind" text NOT NULL,
  "subcontractor_id" text NOT NULL,
  "requested_on" date NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "incomplete_docs" boolean DEFAULT false NOT NULL,
  "notes" text,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "supplier_quotes_id_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "supplier_quotes_project_id_tenant_fk" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id"),
  CONSTRAINT "supplier_quotes_subcontractor_id_tenant_fk" FOREIGN KEY ("tenant_id", "subcontractor_id")
    REFERENCES "subcontractors"("tenant_id", "id"),
  CONSTRAINT "supplier_quotes_kind_check" CHECK (kind IN ('material', 'subcontract')),
  CONSTRAINT "supplier_quotes_status_check" CHECK (status IN ('pending', 'offer_received', 'cancelled')),
  CONSTRAINT "supplier_quotes_subject_code_check" CHECK (subject_code ~ '^[A-Z0-9]{2,8}$')
);
CREATE INDEX IF NOT EXISTS "supplier_quotes_tenant_project_idx" ON "supplier_quotes" ("tenant_id", "project_id");

CREATE TABLE IF NOT EXISTS "supplier_offers" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "project_id" text NOT NULL,
  "quote_id" text NOT NULL,
  "sequence" integer NOT NULL,
  "code" text NOT NULL,
  "received_on" date NOT NULL,
  "status" text DEFAULT 'received' NOT NULL,
  "notes" text,
  "approved_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "approved_at" timestamp,
  "order_id" text REFERENCES "purchase_orders"("id") ON DELETE set null,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "supplier_offers_project_sequence_unique" UNIQUE ("project_id", "sequence"),
  CONSTRAINT "supplier_offers_id_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "supplier_offers_project_id_tenant_fk" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id"),
  CONSTRAINT "supplier_offers_quote_id_tenant_fk" FOREIGN KEY ("tenant_id", "quote_id")
    REFERENCES "supplier_quotes"("tenant_id", "id"),
  CONSTRAINT "supplier_offers_status_check" CHECK (status IN ('received', 'approved', 'cancelled')),
  CONSTRAINT "supplier_offers_sequence_check" CHECK (sequence >= 1)
);
CREATE INDEX IF NOT EXISTS "supplier_offers_quote_idx" ON "supplier_offers" ("quote_id");
CREATE UNIQUE INDEX IF NOT EXISTS "supplier_offers_order_unique" ON "supplier_offers" ("order_id") WHERE "order_id" is not null;

CREATE TABLE IF NOT EXISTS "supplier_offer_lines" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "offer_id" text NOT NULL,
  "lineage_id" text NOT NULL,
  "chapter_code" text NOT NULL,
  "amount_cents" integer NOT NULL,
  CONSTRAINT "supplier_offer_lines_offer_lineage_unique" UNIQUE ("offer_id", "lineage_id"),
  CONSTRAINT "supplier_offer_lines_offer_id_tenant_fk" FOREIGN KEY ("tenant_id", "offer_id")
    REFERENCES "supplier_offers"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "supplier_offer_lines_amount_cents_check" CHECK (amount_cents > 0)
);

CREATE TABLE IF NOT EXISTS "supplier_quote_files" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "quote_id" text NOT NULL,
  "offer_id" text,
  "kind" text NOT NULL,
  "filename" text NOT NULL,
  "pathname" text NOT NULL,
  "content_type" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" text NOT NULL,
  "uploaded_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "supplier_quote_files_quote_id_tenant_fk" FOREIGN KEY ("tenant_id", "quote_id")
    REFERENCES "supplier_quotes"("tenant_id", "id"),
  CONSTRAINT "supplier_quote_files_offer_id_tenant_fk" FOREIGN KEY ("tenant_id", "offer_id")
    REFERENCES "supplier_offers"("tenant_id", "id"),
  CONSTRAINT "supplier_quote_files_kind_check" CHECK (kind IN ('pdf', 'email')),
  CONSTRAINT "supplier_quote_files_size_check" CHECK (size_bytes >= 0)
);
CREATE INDEX IF NOT EXISTS "supplier_quote_files_quote_idx" ON "supplier_quote_files" ("quote_id");

CREATE TABLE IF NOT EXISTS "supplier_quote_events" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "quote_id" text NOT NULL,
  "offer_id" text,
  "action" text NOT NULL,
  "detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "note" text,
  "user_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "supplier_quote_events_quote_id_tenant_fk" FOREIGN KEY ("tenant_id", "quote_id")
    REFERENCES "supplier_quotes"("tenant_id", "id")
);
CREATE INDEX IF NOT EXISTS "supplier_quote_events_quote_created_idx" ON "supplier_quote_events" ("quote_id", "created_at");
