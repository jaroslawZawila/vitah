import { and, eq, sql, subcontractors } from "@repo/db";
import type { Tx } from "./project-client";

// A company's supplier number (PRV025 = 25): one numbering per tenant, never reused. Given when the company is
// created (./subcontractors). `supplier_number` stays nullable for now (the expand step): the deployment before
// this one, and a Preview of an older branch (it shares production's database), still create companies without
// one, so `ensureSupplierNumber` numbers such a company the first time an offer of it is registered. Once no
// such code runs, a later SQL file makes the column NOT NULL and that fallback, and the nullable `supplierCode`
// of the contract, go.

/**
 * In `tx`: the tenant's next supplier number, one past its last. It takes the tenant's numbering lock until the
 * transaction ends, so two companies numbered at once never take the same one.
 */
export async function nextSupplierNumber(tx: Tx, tenantId: string): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`supplier_number:${tenantId}`}))`);
  const [row] = await tx
    .select({ next: sql<number>`coalesce(max(${subcontractors.supplierNumber}), 0) + 1`.mapWith(Number) })
    .from(subcontractors)
    .where(eq(subcontractors.tenantId, tenantId));
  return row?.next ?? 1;
}

/** In `tx`: the company's supplier number, given now if it has none yet; null when the tenant has no such company. */
export async function ensureSupplierNumber(tx: Tx, tenantId: string, subcontractorId: string): Promise<number | null> {
  const company = and(eq(subcontractors.id, subcontractorId), eq(subcontractors.tenantId, tenantId));
  const [row] = await tx.select({ number: subcontractors.supplierNumber }).from(subcontractors).where(company);
  if (!row) return null;
  if (row.number !== null) return row.number;
  const next = await nextSupplierNumber(tx, tenantId);
  // Under the tenant's lock: whoever numbered it meanwhile wins, and this takes theirs.
  const [numbered] = await tx
    .update(subcontractors)
    .set({ supplierNumber: sql`coalesce(${subcontractors.supplierNumber}, ${next})` })
    .where(company)
    .returning({ number: subcontractors.supplierNumber });
  return numbered?.number ?? null;
}
