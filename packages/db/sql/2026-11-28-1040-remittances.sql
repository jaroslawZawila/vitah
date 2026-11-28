-- Compras › Facturas y pagos: an invoice's review apart from its payment (approval_status; only an approved one goes
-- into a remittance), each supplier's bank account with its independent verification (a change is a new row), and
-- the SEPA transfer remittances with their transfers (packages/core/src/remittances.ts). Additive: new columns with
-- defaults the previous deployment never reads, a constraint added NOT VALID and validated on its own, and new
-- tables. Existing invoices start «Pendiente de revisión». Safe to run twice.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "purchase_invoices" ADD COLUMN IF NOT EXISTS "approval_status" text DEFAULT 'pending_review' NOT NULL;
ALTER TABLE "purchase_invoices" ADD COLUMN IF NOT EXISTS "approval_note" text;
ALTER TABLE "purchase_invoices" ADD COLUMN IF NOT EXISTS "approved_by_id" text REFERENCES "users"("id") ON DELETE set null;
ALTER TABLE "purchase_invoices" ADD COLUMN IF NOT EXISTS "approved_at" timestamp;
DO $$ BEGIN
  ALTER TABLE "purchase_invoices" ADD CONSTRAINT "purchase_invoices_approval_status_check"
    CHECK (approval_status IN ('pending_review', 'approved', 'incident')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "purchase_invoices" VALIDATE CONSTRAINT "purchase_invoices_approval_status_check";
EXCEPTION WHEN check_violation THEN RAISE NOTICE 'purchase_invoices_approval_status_check left NOT VALID';
END $$;

CREATE TABLE IF NOT EXISTS "supplier_bank_accounts" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "subcontractor_id" text NOT NULL,
  "iban" text NOT NULL,
  "holder" text NOT NULL,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "verified_at" timestamp,
  "verified_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "verification_note" text,
  "superseded_at" timestamp,
  CONSTRAINT "supplier_bank_accounts_id_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "supplier_bank_accounts_subcontractor_id_tenant_fk" FOREIGN KEY ("tenant_id", "subcontractor_id")
    REFERENCES "subcontractors"("tenant_id", "id"),
  CONSTRAINT "supplier_bank_accounts_iban_check" CHECK (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  CONSTRAINT "supplier_bank_accounts_verified_check" CHECK ((verified_at IS NULL) = (verified_by_id IS NULL))
);
CREATE INDEX IF NOT EXISTS "supplier_bank_accounts_subcontractor_idx" ON "supplier_bank_accounts" ("subcontractor_id");
CREATE UNIQUE INDEX IF NOT EXISTS "supplier_bank_accounts_current_unique" ON "supplier_bank_accounts" ("subcontractor_id")
  WHERE "superseded_at" is null;

CREATE TABLE IF NOT EXISTS "payment_remittances" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "number" integer NOT NULL,
  "requested_on" date NOT NULL,
  "debtor_name" text NOT NULL,
  "debtor_iban" text NOT NULL,
  "pathname" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" text NOT NULL,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "payment_remittances_tenant_number_unique" UNIQUE ("tenant_id", "number"),
  CONSTRAINT "payment_remittances_id_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "payment_remittances_number_check" CHECK (number >= 1 AND size_bytes >= 0)
);

CREATE TABLE IF NOT EXISTS "payment_remittance_lines" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "remittance_id" text NOT NULL,
  "invoice_id" text NOT NULL,
  "bank_account_id" text NOT NULL,
  "creditor_name" text NOT NULL,
  "iban" text NOT NULL,
  "amount_cents" integer NOT NULL,
  "concept" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "payment_id" text REFERENCES "purchase_payments"("id") ON DELETE set null,
  "result_note" text,
  "resolved_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "resolved_at" timestamp,
  CONSTRAINT "payment_remittance_lines_remittance_id_tenant_fk" FOREIGN KEY ("tenant_id", "remittance_id")
    REFERENCES "payment_remittances"("tenant_id", "id"),
  CONSTRAINT "payment_remittance_lines_invoice_id_tenant_fk" FOREIGN KEY ("tenant_id", "invoice_id")
    REFERENCES "purchase_invoices"("tenant_id", "id"),
  CONSTRAINT "payment_remittance_lines_bank_account_id_tenant_fk" FOREIGN KEY ("tenant_id", "bank_account_id")
    REFERENCES "supplier_bank_accounts"("tenant_id", "id"),
  CONSTRAINT "payment_remittance_lines_status_check" CHECK (status IN ('pending', 'executed', 'rejected')),
  CONSTRAINT "payment_remittance_lines_amount_check" CHECK (amount_cents > 0)
);
CREATE INDEX IF NOT EXISTS "payment_remittance_lines_remittance_idx" ON "payment_remittance_lines" ("remittance_id");
CREATE UNIQUE INDEX IF NOT EXISTS "payment_remittance_lines_pending_invoice_unique" ON "payment_remittance_lines" ("invoice_id")
  WHERE "status" = 'pending';
