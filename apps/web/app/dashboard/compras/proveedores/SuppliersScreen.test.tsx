// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../../../messages/es.json";
import { tenantSuppliers } from "../../../../test/supplier-fixture";
import SuppliersScreen from "./SuppliersScreen";

function renderScreen(suppliers = tenantSuppliers) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <SuppliersScreen suppliers={suppliers} />
    </NextIntlClientProvider>,
  );
}

const table = () => within(screen.getByRole("table", { name: "Proveedores y sus compras" }));
const bodyRows = () => within(table().getAllByRole("rowgroup")[1]!).getAllByRole("row");
const names = () => bodyRows().map((row) => within(row).getAllByRole("cell")[1]!.querySelector("a")!.textContent);

describe("SuppliersScreen", () => {
  it("lists the suppliers with orders, owed first, each with its code, CIF, figures and documentation; no tiles on top", () => {
    renderScreen();
    expect(screen.getByRole("heading", { level: 1, name: "Proveedores" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Resumen" })).not.toBeInTheDocument();
    // Only what includes VAT says so: what is owed, as Administration pays it. The rest is without, unmarked.
    for (const name of ["Código", "Obras", "Contratado", "Facturado", "Pagado", "Pendiente · IVA incl.", "Documentación"]) {
      expect(table().getByRole("columnheader", { name })).toBeInTheDocument();
    }

    expect(names()).toEqual(["Montajes Steel Norte S.L.", "Piedra de Liébana S.L."]);
    const [msn, liebana] = bodyRows();
    expect(within(msn!).getAllByRole("cell")[0]).toHaveTextContent("PRV001");
    // The CIF is always masked in the list.
    expect(msn).toHaveTextContent("Empresa subcontratista · B39•••450");
    expect(msn).toHaveTextContent("2 caducados");
    expect(liebana).toHaveTextContent("Proveedor de material · B39•••322");
    expect(liebana).toHaveTextContent("No aplica (sin CAE)");
    expect(liebana).toHaveTextContent("4.200,00 vencido");
    expect(table().getByRole("link", { name: "Montajes Steel Norte S.L." })).toHaveAttribute("href", "/dashboard/compras/proveedores/sup-msn");
    // The shown ones' totals.
    const total = within(table().getAllByRole("rowgroup")[2]!).getByRole("row");
    expect(total).toHaveTextContent("Total2 proveedores");
    expect(total).toHaveTextContent("90.120,00");
    expect(total).toHaveTextContent("17.700,00");
    // Who manages companies registers a new one (in Subcontratas).
    expect(screen.getByRole("link", { name: "Registrar proveedor" })).toHaveAttribute("href", "/dashboard/subcontratas/empresas/nueva");
  });

  it("offers no registering to who can't", () => {
    renderScreen({ ...tenantSuppliers, canManage: false });
    expect(screen.queryByRole("link", { name: "Registrar proveedor" })).not.toBeInTheDocument();
  });

  it("filters by what is owed, past due or with expired documents, by type, and by name, CIF or code", async () => {
    renderScreen();
    const groups = within(screen.getByRole("group", { name: "Mostrar" }));
    await userEvent.click(groups.getByRole("button", { name: /Con vencidas/ }));
    expect(names()).toEqual(["Piedra de Liébana S.L."]);
    await userEvent.click(groups.getByRole("button", { name: /Documentación caducada\s*1/ }));
    expect(names()).toEqual(["Montajes Steel Norte S.L."]);
    await userEvent.click(groups.getByRole("button", { name: /Todos/ }));
    expect(names()).toHaveLength(3);

    const type = screen.getByRole("combobox", { name: "Tipo" });
    await userEvent.selectOptions(type, "supplier");
    expect(names()).toEqual(["Piedra de Liébana S.L.", "Yesos y Placas del Norte S.L."]);
    await userEvent.selectOptions(type, "subcontract");
    expect(names()).toEqual(["Montajes Steel Norte S.L."]);
    await userEvent.selectOptions(type, "all");

    const search = screen.getByRole("searchbox", { name: "Nombre, CIF o código del proveedor" });
    await userEvent.type(search, "yesos");
    expect(names()).toEqual(["Yesos y Placas del Norte S.L."]);
    // One from before the codes shows none.
    expect(within(bodyRows()[0]!).getAllByRole("cell")[0]).not.toHaveTextContent("PRV");
    await userEvent.clear(search);
    await userEvent.type(search, "prv002");
    expect(names()).toEqual(["Piedra de Liébana S.L."]);
    // A CIF as it is written, with its separators.
    await userEvent.clear(search);
    await userEvent.type(search, "B-39 123450");
    expect(names()).toEqual(["Montajes Steel Norte S.L."]);
    // A few letters of a name are not a code: "pr" is in every PRV… and must not keep them all.
    await userEvent.clear(search);
    await userEvent.type(search, "pr");
    expect(screen.getAllByText("Ningún proveedor con estos filtros.").length).toBeGreaterThan(0);
    await userEvent.clear(search);
    await userEvent.type(search, "pi");
    expect(names()).toEqual(["Piedra de Liébana S.L."]);
  });

  it("says so when there are no companies", () => {
    renderScreen({ ...tenantSuppliers, suppliers: [] });
    expect(screen.getAllByText("Todavía no hay empresas en Subcontratas.").length).toBeGreaterThan(0);
  });
});
