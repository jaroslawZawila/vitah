-- Ventas › Contratos (packages/core/src/contracts.ts): the contract with the client, one per accepted budget
-- revision, and its files (each Word version, the signed copy, the annexes; none ever replaced or deleted).
-- Additive: new tables the previous deployment never reads. Safe to run twice.

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "sales_contracts" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "project_id" text NOT NULL,
  "revision_id" text NOT NULL,
  "status" text DEFAULT 'pending_signature' NOT NULL,
  "amount_cents" integer NOT NULL,
  "signed_checked_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "signed_checked_at" timestamp,
  "created_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "sales_contracts_revision_unique" UNIQUE ("revision_id"),
  CONSTRAINT "sales_contracts_id_tenant_id_unique" UNIQUE ("id", "tenant_id"),
  CONSTRAINT "sales_contracts_project_id_tenant_fk" FOREIGN KEY ("tenant_id", "project_id") REFERENCES "projects"("tenant_id", "id"),
  CONSTRAINT "sales_contracts_revision_id_tenant_fk" FOREIGN KEY ("tenant_id", "revision_id")
    REFERENCES "budget_revisions"("tenant_id", "id"),
  CONSTRAINT "sales_contracts_status_check" CHECK (status IN ('pending_signature', 'signed')),
  CONSTRAINT "sales_contracts_signed_check" CHECK (status <> 'signed' OR (signed_checked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "sales_contracts_project_idx" ON "sales_contracts" ("project_id");

CREATE TABLE IF NOT EXISTS "sales_contract_files" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "contract_id" text NOT NULL,
  "kind" text NOT NULL,
  "version" integer NOT NULL,
  "filename" text NOT NULL,
  "pathname" text NOT NULL,
  "content_type" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" text NOT NULL,
  "note" text,
  "uploaded_by_id" text REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "sales_contract_files_contract_kind_version_unique" UNIQUE ("contract_id", "kind", "version"),
  CONSTRAINT "sales_contract_files_contract_id_tenant_fk" FOREIGN KEY ("tenant_id", "contract_id")
    REFERENCES "sales_contracts"("tenant_id", "id"),
  CONSTRAINT "sales_contract_files_kind_check" CHECK (kind IN ('word', 'signed', 'annex')),
  CONSTRAINT "sales_contract_files_size_check" CHECK (size_bytes >= 0 AND version >= 1)
);
