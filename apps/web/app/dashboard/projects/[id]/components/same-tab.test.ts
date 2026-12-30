import { describe, expect, it } from "vitest";
import { sameTabHref } from "./same-tab";

const A = "/dashboard/projects/p-1";
const B = "/dashboard/projects/p-2";

describe("sameTabHref", () => {
  it.each([
    ["", ""],
    ["/budget", "/budget"],
    ["/budget/lines", "/budget/lines"],
    ["/budget/pdf", "/budget"],
    ["/obra", "/obra"],
    ["/obra/costes", "/obra/costes"],
    ["/obra/planificacion/editar", "/obra/planificacion"],
    ["/payments", "/payments"],
    ["/documents", "/documents"],
    ["/garantia", "/garantia"],
    // A record is only of its own project: the other's list.
    ["/obra/avance/05", "/obra/planificacion"],
    ["/compras/o-1/editar", "/compras"],
    ["/payments/h-1", "/payments"],
    ["/garantia/c-1", "/garantia"],
    ["/photos", ""],
  ])("%s", (from, to) => {
    expect(sameTabHref(`${A}${from}`, null, "p-2")).toBe(`${B}${to}`);
  });

  it("keeps the offers to approve", () => {
    expect(sameTabHref(`${A}/compras`, "ofertas", "p-2")).toBe(`${B}/compras?vista=ofertas`);
    expect(sameTabHref(`${A}/compras/o-1`, "ofertas", "p-2")).toBe(`${B}/compras`);
  });
});
