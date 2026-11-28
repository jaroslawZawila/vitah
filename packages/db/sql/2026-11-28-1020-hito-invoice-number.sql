-- Ventas › Facturas y cobros: the number Administración gives a hito's invoice (packages/core/src/hitos.ts), once
-- in the company. Additive: a nullable column the previous deployment never reads, and a partial unique index.
-- Safe to run twice.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "obra_hitos" ADD COLUMN IF NOT EXISTS "invoice_number" text;
CREATE UNIQUE INDEX IF NOT EXISTS "obra_hitos_tenant_invoice_number_unique" ON "obra_hitos" ("tenant_id", "invoice_number")
  WHERE "invoice_number" is not null;
