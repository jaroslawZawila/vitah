-- CV-05 «La IA solo avisa»: the AI's review of purchase documents (packages/core/src/purchase-document-checks.ts) also
-- reads the PDFs and e-mails of a quote request's folder (supplier_quote_files). A check now points to one of four
-- subjects: an order document's version, an invoice's PDF, a payment's proof or a quote file, which has no order
-- (order_id becomes nullable, set exactly for the order's files). Expand only: a nullable column, a dropped NOT NULL
-- the previous deployment never relies on (it only ever writes an order), two indexes and a unique key on the quote
-- files (a small table: no CONCURRENTLY needed), a unique key, a tenant-composite foreign key
-- on a column still empty, and the subject check widened (every existing row passes it). Run it BEFORE the code: the
-- new code names quote_file_id in every read of the table. Safe to run twice.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "purchase_document_checks" ADD COLUMN IF NOT EXISTS "quote_file_id" text;
ALTER TABLE "purchase_document_checks" ALTER COLUMN "order_id" DROP NOT NULL;

-- The review's queue reads the tenant's quote files of the last day; an offer's warnings, its files.
CREATE INDEX IF NOT EXISTS "supplier_quote_files_tenant_created_idx" ON "supplier_quote_files" ("tenant_id", "created_at");
CREATE INDEX IF NOT EXISTS "supplier_quote_files_offer_idx" ON "supplier_quote_files" ("offer_id");

-- The key a check points to: (tenant_id, id) of the quote file.
DO $$ BEGIN
  ALTER TABLE "supplier_quote_files" ADD CONSTRAINT "supplier_quote_files_id_tenant_id_unique" UNIQUE ("id", "tenant_id");
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "purchase_document_checks" ADD CONSTRAINT "purchase_document_checks_quote_file_unique" UNIQUE ("quote_file_id");
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;

-- A check goes with its file, of the same tenant (found by what it is, whatever its name).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.purchase_document_checks'::regclass AND contype = 'f'
      AND confrelid = 'public.supplier_quote_files'::regclass
  ) THEN
    ALTER TABLE "purchase_document_checks" ADD CONSTRAINT "purchase_document_checks_quote_file_id_tenant_fk"
      FOREIGN KEY ("tenant_id", "quote_file_id") REFERENCES "supplier_quote_files"("tenant_id", "id") ON DELETE cascade;
  END IF;
END $$;

-- Exactly one subject, and an order exactly for the order's files.
ALTER TABLE "purchase_document_checks" DROP CONSTRAINT IF EXISTS "purchase_document_checks_subject_check";
ALTER TABLE "purchase_document_checks" ADD CONSTRAINT "purchase_document_checks_subject_check"
  CHECK (num_nonnulls(document_version_id, invoice_file_id, payment_id, quote_file_id) = 1) NOT VALID;
ALTER TABLE "purchase_document_checks" DROP CONSTRAINT IF EXISTS "purchase_document_checks_order_check";
ALTER TABLE "purchase_document_checks" ADD CONSTRAINT "purchase_document_checks_order_check"
  CHECK ((order_id IS NULL) = (quote_file_id IS NOT NULL)) NOT VALID;

DO $$ BEGIN
  ALTER TABLE "purchase_document_checks" VALIDATE CONSTRAINT "purchase_document_checks_subject_check";
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'NOT VALID: purchase_document_checks_subject_check on purchase_document_checks (existing rows break it)';
END $$;
DO $$ BEGIN
  ALTER TABLE "purchase_document_checks" VALIDATE CONSTRAINT "purchase_document_checks_order_check";
EXCEPTION WHEN check_violation THEN
  RAISE NOTICE 'NOT VALID: purchase_document_checks_order_check on purchase_document_checks (existing rows break it)';
END $$;
