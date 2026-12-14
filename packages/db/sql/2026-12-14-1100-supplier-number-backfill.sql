-- Compras › Proveedores: every company has its supplier code (PRV025) from the day it is created, instead of
-- from its first offer. The new code numbers a company when it is created; this numbers the ones that exist and
-- have none yet, per tenant, after the tenant's last number, the oldest company first. Numbers already given
-- (they are part of the offers' codes) never change.
--
-- Run it before or after the code: the old code numbers a company at its first offer only when it has none, and
-- the new code does the same for one this file has not reached. Run again, it finds nothing to number.

-- Never queue the portal behind this file: if a lock is not free in 5 s it fails, whole, and is run again.
SET LOCAL lock_timeout = '5s';

-- The lock the code numbers a company under (`nextSupplierNumber`), for every tenant and until this file commits:
-- a company created meanwhile waits, instead of taking a number this file is about to give. Every tenant, not only
-- those with a company to number now: the older code may add one between this statement and the next.
SELECT pg_advisory_xact_lock(hashtext('supplier_number:' || id)) FROM (SELECT id FROM "tenants" ORDER BY id) AS every_tenant;

WITH last AS (
  SELECT tenant_id, coalesce(max(supplier_number), 0) AS number FROM "subcontractors" GROUP BY tenant_id
),
numbered AS (
  SELECT s.id, last.number + row_number() OVER (PARTITION BY s.tenant_id ORDER BY s.created_at, s.id) AS number
  FROM "subcontractors" s
  JOIN last ON last.tenant_id = s.tenant_id
  WHERE s.supplier_number IS NULL
)
UPDATE "subcontractors" s SET supplier_number = numbered.number FROM numbered WHERE numbered.id = s.id;
