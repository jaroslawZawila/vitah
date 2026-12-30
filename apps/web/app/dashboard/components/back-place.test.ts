import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import { BACK_RECORDS, backPlaceOf } from "./back-place";

const P = "/dashboard/projects/p-1";

describe("backPlaceOf", () => {
  it.each([
    ["/dashboard/projects", { title: "projects" }],
    [`${P}/compras`, { part: "projectTabs.purchases" }],
    [`${P}/compras/o-1`, { record: "order" }],
    [`${P}/payments/h-1`, { record: "hito" }],
    [`${P}/obra/hitos`, { record: "milestones" }],
    [`${P}/obra/avance/05`, { record: "chapter" }],
    [`${P}/budget/lines`, { part: "projectTabs.budget" }],
    ["/dashboard/compras/facturas", { part: "purchaseTabs.invoices" }],
    ["/dashboard/compras/facturas/i-1", { record: "invoice" }],
    ["/dashboard/gerencia/remesas/r-1", { record: "remittance" }],
    ["/dashboard/subcontratas/trabajadores/w-1", { record: "worker" }],
    ["/dashboard/users", { title: "users" }],
  ])("names %s", (pathname, place) => {
    expect(backPlaceOf(pathname)).toEqual(place);
  });

  it("has words for every record, in both languages", () => {
    for (const messages of [es, en]) expect(Object.keys(messages.navigation.to).sort()).toEqual([...BACK_RECORDS].sort());
  });

  it("is never a form: nobody goes back to one", () => {
    // Every form or wizard there is, by its folder's name.
    const root = path.join(import.meta.dirname, "..");
    const pages = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? pages(path.join(dir, e.name)) : e.name === "page.tsx" ? [path.relative(root, dir)] : [],
      );
    const forms = pages(root).filter(
      (page) => /(^|\/)(nuevo|nueva|new|editar|modificado)$/.test(page) && !page.includes("solicitudes") && !page.startsWith("compras/remesas"),
    );
    expect(forms.length).toBeGreaterThan(10);
    expect(forms.filter((page) => backPlaceOf(`/dashboard/${page.replace(/\[\w+\]/g, "x-1")}`) !== null)).toEqual([]);
  });
});
