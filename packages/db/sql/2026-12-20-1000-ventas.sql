-- Ventas (the functional spec «Vitah — Ventas: Clientes y Facturación»):
--
-- 1. A hito goes on Ventas' list to invoice when the técnico marks it «Hito alcanzado y facturar» (or the contract it
--    is invoiced at is signed), and goes back to «Pendiente» while its invoice is not registered: a request is
--    withdrawn, kept as history, and Administración marks the correction seen. One live request per hito.
-- 2. `obra_hitos.invoice_on_signing`: H0 («Señal de reserva») is invoiced when the contract is signed.
-- 3. `obra_hito_payments`: each collection of a hito, partial ones too, with its proof. The single payment each
--    hito had is copied in as its first.
-- 4. Ventas › Clientes: `customers` (the person buying the home, numbered CLI001…), their PDFs and history, and
--    `projects.customer_id`. Every app client becomes a customer linked to their account, and their projects
--    point at it.
--
-- Run it BEFORE the code (the new code reads and writes every new column and table). The old code keeps working on
-- it: it never reads the new columns, its `ON CONFLICT DO NOTHING` insert of a request still finds a unique index,
-- and the payment it writes on `obra_hitos` stays what the new code reads as "collected in full". Safe to run twice.

-- Never queue the portal behind this file: if a lock is not free in 5 s it fails, whole, and is run again.
SET LOCAL lock_timeout = '5s';

-- ─── 1. Invoice requests ────────────────────────────────────────────────────

ALTER TABLE "obra_invoice_requests" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'chapters' NOT NULL;
ALTER TABLE "obra_invoice_requests" ADD COLUMN IF NOT EXISTS "withdrawn_at" timestamp;
ALTER TABLE "obra_invoice_requests" ADD COLUMN IF NOT EXISTS "withdrawn_by_id" text REFERENCES "users"("id") ON DELETE set null;
ALTER TABLE "obra_invoice_requests" ADD COLUMN IF NOT EXISTS "withdrawal_seen_at" timestamp;
ALTER TABLE "obra_invoice_requests" ADD COLUMN IF NOT EXISTS "withdrawal_seen_by_id" text REFERENCES "users"("id") ON DELETE set null;
ALTER TABLE "obra_invoice_requests" ALTER COLUMN "chapter_code" DROP NOT NULL;

-- The partial index first, so a hito is never left without one.
CREATE UNIQUE INDEX IF NOT EXISTS "obra_invoice_requests_hito_live_unique" ON "obra_invoice_requests" ("hito_id")
  WHERE "withdrawn_at" is null;
ALTER TABLE "obra_invoice_requests" DROP CONSTRAINT IF EXISTS "obra_invoice_requests_hito_unique";
DROP INDEX IF EXISTS "obra_invoice_requests_hito_unique";

ALTER TABLE "obra_invoice_requests" DROP CONSTRAINT IF EXISTS "obra_invoice_requests_source_check";
ALTER TABLE "obra_invoice_requests" ADD CONSTRAINT "obra_invoice_requests_source_check"
  CHECK (source IN ('chapters', 'manual', 'signing')) NOT VALID;
ALTER TABLE "obra_invoice_requests" VALIDATE CONSTRAINT "obra_invoice_requests_source_check";
ALTER TABLE "obra_invoice_requests" DROP CONSTRAINT IF EXISTS "obra_invoice_requests_withdrawal_check";
ALTER TABLE "obra_invoice_requests" ADD CONSTRAINT "obra_invoice_requests_withdrawal_check"
  CHECK ((withdrawn_by_id IS NULL OR withdrawn_at IS NOT NULL)
    AND (withdrawal_seen_at IS NULL OR withdrawn_at IS NOT NULL)
    AND (withdrawal_seen_by_id IS NULL OR withdrawal_seen_at IS NOT NULL)) NOT VALID;
ALTER TABLE "obra_invoice_requests" VALIDATE CONSTRAINT "obra_invoice_requests_withdrawal_check";

ALTER TABLE "obra_hito_events" DROP CONSTRAINT IF EXISTS "obra_hito_events_action_check";
ALTER TABLE "obra_hito_events" ADD CONSTRAINT "obra_hito_events_action_check"
  CHECK (action IN ('acta_uploaded', 'acta_removed', 'invoice_uploaded', 'invoice_removed', 'payment_registered',
    'payment_cancelled', 'invoice_requested', 'invoice_request_withdrawn')) NOT VALID;
ALTER TABLE "obra_hito_events" VALIDATE CONSTRAINT "obra_hito_events_action_check";

-- ─── 2. Hitos invoiced at signing ───────────────────────────────────────────

DO $$
DECLARE
  r record;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'obra_hitos' AND column_name = 'invoice_on_signing'
  ) THEN
    ALTER TABLE "obra_hitos" ADD COLUMN "invoice_on_signing" boolean DEFAULT false NOT NULL;
    -- The standard plan's H0 is the one billed «En la firma del contrato»; only when the column is new. Row by row:
    -- an old row that breaks a constraint added NOT VALID is left as it was (a notice says which).
    FOR r IN SELECT "id" FROM "obra_hitos" WHERE "code" = 'H0' LOOP
      BEGIN
        UPDATE "obra_hitos" SET "invoice_on_signing" = true WHERE "id" = r."id";
      EXCEPTION WHEN check_violation OR foreign_key_violation THEN
        RAISE NOTICE 'hito % not marked as invoiced at signing: %', r."id", SQLERRM;
      END;
    END LOOP;
  END IF;
END $$;

-- ─── 3. Hito payments ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "obra_hito_payments" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "project_id" text NOT NULL,
  "hito_id" text NOT NULL,
  "paid_on" date NOT NULL,
  "amount_cents" integer NOT NULL,
  "proof_filename" text,
  "proof_pathname" text,
  "proof_content_type" text,
  "proof_size_bytes" integer,
  "note" text,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "cancelled_at" timestamp,
  "cancelled_by_id" text REFERENCES "users"("id") ON DELETE set null,
  CONSTRAINT "obra_hito_payments_project_id_tenant_fk" FOREIGN KEY ("tenant_id", "project_id")
    REFERENCES "projects"("tenant_id", "id"),
  CONSTRAINT "obra_hito_payments_hito_id_tenant_fk" FOREIGN KEY ("tenant_id", "hito_id")
    REFERENCES "obra_hitos"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "obra_hito_payments_amount_check" CHECK (amount_cents > 0),
  CONSTRAINT "obra_hito_payments_proof_check"
    CHECK ((proof_pathname IS NULL) = (proof_size_bytes IS NULL) AND proof_size_bytes >= 0),
  CONSTRAINT "obra_hito_payments_cancelled_check" CHECK (cancelled_by_id IS NULL OR cancelled_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS "obra_hito_payments_hito_idx" ON "obra_hito_payments" ("hito_id");
CREATE INDEX IF NOT EXISTS "obra_hito_payments_project_idx" ON "obra_hito_payments" ("project_id");

-- Each hito's one payment, as its first (who registered it is in its events, not copied).
INSERT INTO "obra_hito_payments" ("id", "tenant_id", "project_id", "hito_id", "paid_on", "amount_cents", "created_at")
SELECT gen_random_uuid()::text, h."tenant_id", h."project_id", h."id", h."paid_on", h."paid_amount_cents", h."updated_at"
FROM "obra_hitos" h
WHERE h."paid_on" IS NOT NULL AND h."paid_amount_cents" > 0
  AND NOT EXISTS (SELECT 1 FROM "obra_hito_payments" p WHERE p."hito_id" = h."id");

-- ─── 4. Customers ───────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "customers" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "number" integer NOT NULL,
  "first_name" text NOT NULL,
  "surnames" text,
  "tax_id" text,
  "email" text,
  "phone" text,
  "address" text,
  "postal_code" text,
  "city" text,
  "province" text,
  "user_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "customers_id_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "customers_tenant_number_unique" UNIQUE ("tenant_id", "number"),
  CONSTRAINT "customers_user_unique" UNIQUE ("user_id"),
  CONSTRAINT "customers_number_check" CHECK (number >= 1)
);

CREATE TABLE IF NOT EXISTS "customer_files" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "customer_id" text NOT NULL,
  "filename" text NOT NULL,
  "pathname" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" text NOT NULL,
  "uploaded_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "customer_files_customer_id_tenant_fk" FOREIGN KEY ("tenant_id", "customer_id")
    REFERENCES "customers"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "customer_files_size_check" CHECK (size_bytes >= 0)
);
CREATE INDEX IF NOT EXISTS "customer_files_customer_idx" ON "customer_files" ("customer_id");

CREATE TABLE IF NOT EXISTS "customer_events" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "customer_id" text NOT NULL,
  "user_id" text REFERENCES "users"("id") ON DELETE set null,
  "action" text NOT NULL,
  "detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "customer_events_customer_id_tenant_fk" FOREIGN KEY ("tenant_id", "customer_id")
    REFERENCES "customers"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "customer_events_action_check" CHECK (action IN ('created', 'updated', 'file_added', 'app_account_linked'))
);
CREATE INDEX IF NOT EXISTS "customer_events_customer_idx" ON "customer_events" ("customer_id");

ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "customer_id" text;
CREATE INDEX IF NOT EXISTS "projects_customer_idx" ON "projects" ("customer_id");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_customer_id_tenant_fk') THEN
    ALTER TABLE "projects" ADD CONSTRAINT "projects_customer_id_tenant_fk" FOREIGN KEY ("tenant_id", "customer_id")
      REFERENCES "customers"("tenant_id", "id") NOT VALID;
  END IF;
END $$;
ALTER TABLE "projects" VALIDATE CONSTRAINT "projects_customer_id_tenant_fk";

-- Every app client not yet a customer becomes one, numbered after the tenant's last, oldest first.
INSERT INTO "customers" ("id", "tenant_id", "number", "first_name", "surnames", "email", "phone", "address", "user_id",
  "created_at")
SELECT gen_random_uuid()::text, u."tenant_id",
  coalesce((SELECT max(c."number") FROM "customers" c WHERE c."tenant_id" = u."tenant_id"), 0)
    + row_number() OVER (PARTITION BY u."tenant_id" ORDER BY u."created_at", u."id"),
  coalesce(nullif(trim(p."first_name"), ''), nullif(trim(u."name"), ''), u."email"),
  nullif(trim(p."surnames"), ''), u."email", p."phone", p."address", u."id", u."created_at"
FROM "users" u
LEFT JOIN "client_profiles" p ON p."user_id" = u."id"
WHERE u."role" = 'client'
  AND NOT EXISTS (SELECT 1 FROM "customers" c WHERE c."user_id" = u."id");

INSERT INTO "customer_events" ("id", "tenant_id", "customer_id", "action", "detail", "created_at")
SELECT gen_random_uuid()::text, c."tenant_id", c."id", 'created', '{"from":"app_account"}'::jsonb, c."created_at"
FROM "customers" c
WHERE c."user_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "customer_events" e WHERE e."customer_id" = c."id");

-- Each project points at its app client's customer. Row by row: an old project that breaks a constraint added NOT
-- VALID (a stage out of range, say) can't be written until it is fixed; it is left without one, and a notice says so.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p."id", c."id" AS "customer_id"
    FROM "projects" p
    JOIN "customers" c ON c."user_id" = p."client_user_id" AND c."tenant_id" = p."tenant_id"
    WHERE p."customer_id" IS NULL
  LOOP
    BEGIN
      UPDATE "projects" SET "customer_id" = r."customer_id" WHERE "id" = r."id";
    EXCEPTION WHEN check_violation OR foreign_key_violation THEN
      RAISE NOTICE 'project % left without its customer: %', r."id", SQLERRM;
    END;
  END LOOP;
END $$;
