// 2026-12-14-1100-supplier-number-backfill.sql numbers the companies that have no supplier number yet. It can never
// be edited once applied, so what it does to the rows is pinned here (integrity-migrations.test.ts only checks the
// schema it leaves).

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { packageRoot, pushSchema } from "../src/ops/connection";
import { dropScratch, scratchDatabase } from "./scratch";

const FILE = join(packageRoot, "sql/2026-12-14-1100-supplier-number-backfill.sql");

afterAll(dropScratch);

/** A company of tenant `t`, created on a day of June 2026, with its number (null: none yet). */
const company = (id: string, t: string, day: number, number: number | null) => `
  insert into subcontractors (id, tenant_id, kind, legal_name, tax_id, address, postal_code, city, province, rea_region, supplier_number, created_at)
    values ('${id}', '${t}', 'company', 'Empresa ${id}', 'B-${id}', 'Calle 1', '39001', 'Santander', 'Cantabria', 'cb', ${number ?? "null"}, '2026-06-${String(day).padStart(2, "0")}T10:00:00Z');`;

describe("the supplier number backfill", () => {
  it("numbers each tenant's companies without one after its last, the oldest first, and changes no number already given", async () => {
    const db = await scratchDatabase();
    pushSchema(db.url);
    await db.query(`
      insert into tenants (id, name, slug) values ('a', 'Tenant a', 'tenant-a'), ('b', 'Tenant b', 'tenant-b'), ('c', 'Tenant c', 'tenant-c');
      ${company("a-offer-7", "a", 1, 7)}
      ${company("a-offer-3", "a", 2, 3)}
      ${company("a-newest", "a", 20, null)}
      ${company("a-oldest", "a", 5, null)}
      ${company("a-middle", "a", 9, null)}
      ${company("b-second", "b", 12, null)}
      ${company("b-first", "b", 11, null)}
      ${company("c-numbered", "c", 3, 1)}`);
    const numbers = async () =>
      Object.fromEntries((await db.query<{ id: string; n: number | null }>("select id, supplier_number as n from subcontractors order by id")).map((r) => [r.id, r.n]));
    const sql = await readFile(FILE, "utf8");

    await db.query(sql);
    const numbered = {
      // Tenant a: its numbers stay (they are in its offers' codes), the rest follow its last, 7, by age.
      "a-offer-7": 7,
      "a-offer-3": 3,
      "a-oldest": 8,
      "a-middle": 9,
      "a-newest": 10,
      // Tenant b numbers its own from 1.
      "b-first": 1,
      "b-second": 2,
      // Nothing to number in tenant c.
      "c-numbered": 1,
    };
    expect(await numbers()).toEqual(numbered);

    // Run again (applied by hand, then by the runner), it finds nothing to number.
    await db.query(sql);
    expect(await numbers()).toEqual(numbered);
  }, 120_000);
});
