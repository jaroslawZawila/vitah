import { describe, expect, it } from "vitest";
import { flowFilters, flowPage, hasFlowFilter, hasInvoicesFilter, invoicesPage, oldOrdersRedirect, parseFlowQuery, parseInvoicesQuery } from "./list-query";

describe("Compras' one list query", () => {
  it("reads the filters and the page from the URL", () => {
    const query = parseFlowQuery({ etapa: "oferta", obra: "p-1", proveedor: "s-1", tipo: "material", retraso: "1", q: " piedra ", page: "3" });
    expect(query).toEqual({
      stage: "offer_received",
      projectId: "p-1",
      supplierId: "s-1",
      kind: "material",
      lateOnly: true,
      query: "piedra",
      page: 3,
    });
    expect(hasFlowFilter(query)).toBe(true);
    expect(flowPage(query)).toEqual({
      stage: "offer_received",
      projectId: "p-1",
      supplierId: "s-1",
      kind: "material",
      late: "1",
      q: "piedra",
      page: 3,
      limit: 50,
    });
    // The export: the same filters, no page.
    expect(flowFilters(query)).not.toHaveProperty("page");
  });

  it("takes what it doesn't understand as no filter and the first page", () => {
    const query = parseFlowQuery({ etapa: "offer_received", tipo: "x", page: "0", retraso: "si" });
    expect(query).toEqual({ stage: "all", projectId: "", supplierId: "", kind: "all", lateOnly: false, query: "", page: 1 });
    expect(hasFlowFilter(query)).toBe(false);
    for (const page of ["-2", "1.5", "abc", "99999999999", ""]) expect(parseFlowQuery({ page }).page).toBe(1);
    // A repeated parameter counts once.
    expect(parseFlowQuery({ page: ["4", "9"] }).page).toBe(4);
  });

  it("doesn't count a project's own obra as a filter", () => {
    const query = parseFlowQuery({ obra: "p-1" });
    expect(hasFlowFilter(query)).toBe(true);
    expect(hasFlowFilter(query, true)).toBe(false);
  });

  it("takes the old Pedidos list's addresses to the one list", () => {
    expect(oldOrdersRedirect({})).toBeNull();
    expect(oldOrdersRedirect({ etapa: "pedido", obra: "p-1" })).toBeNull();
    expect(oldOrdersRedirect({ estado: "pending", obra: "p-1" })).toBe("/dashboard/compras?obra=p-1&etapa=tramitacion");
    expect(oldOrdersRedirect({ estado: "open", retraso: "1", obra: "p-1", q: "piedra" })).toBe(
      "/dashboard/compras?obra=p-1&retraso=1&q=piedra&etapa=pedido",
    );
    expect(oldOrdersRedirect({ estado: "done" })).toBe("/dashboard/compras?etapa=pedido");
    expect(oldOrdersRedirect({ estado: "cancelled" })).toBe("/dashboard/compras?etapa=cancelada");
    // A period the one list doesn't filter by is dropped; the orders by supplier are Proveedores' now.
    expect(oldOrdersRedirect({ desde: "2026-01-01", hasta: "2026-02-01", proveedor: "s-1" })).toBe("/dashboard/compras?proveedor=s-1");
    expect(oldOrdersRedirect({ vista: "proveedores", estado: "open" })).toBe("/dashboard/compras/proveedores");
  });
});

describe("Compras › Facturas query", () => {
  it("reads the filters and the page from the URL", () => {
    const query = parseInvoicesQuery({ estado: "overdue", obra: "p-1", proveedor: "s-1", q: "F26", page: "2" });
    expect(query).toEqual({ group: "overdue", projectId: "p-1", supplierId: "s-1", query: "F26", page: 2 });
    expect(invoicesPage(query)).toEqual({ group: "overdue", projectId: "p-1", supplierId: "s-1", q: "F26", page: 2, limit: 50 });
    expect(hasInvoicesFilter(query)).toBe(true);
  });

  it("falls back to every invoice, first page", () => {
    const query = parseInvoicesQuery({ estado: "pending", page: "x" });
    expect(query).toEqual({ group: "all", projectId: "", supplierId: "", query: "", page: 1 });
    expect(hasInvoicesFilter(query)).toBe(false);
  });
});
