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
const names = () => table().getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0]!.querySelector("a")!.textContent);

describe("SuppliersScreen", () => {
  it("lists the suppliers with orders, owed first, each with its code and its figures; no tiles on top", () => {
    renderScreen();
    expect(screen.getByRole("heading", { level: 1, name: "Proveedores" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Resumen" })).not.toBeInTheDocument();
    expect(screen.queryByText(/proveedores con pedidos/)).not.toBeInTheDocument();
    // Each column says its VAT: contracted, invoiced and paid as compared with the cost, owed as Administration pays it.
    for (const name of ["Contratado · sin IVA", "Facturado · sin IVA", "Pagado · sin IVA", "Pendiente · IVA incl."]) {
      expect(table().getByRole("columnheader", { name })).toBeInTheDocument();
    }

    expect(names()).toEqual(["Montajes Steel Norte S.L.", "Piedra de Liébana S.L."]);
    const [msn, liebana] = table().getAllByRole("row").slice(1);
    expect(msn).toHaveTextContent("CAE pendiente");
    expect(msn).toHaveTextContent("PRV001 · Empresa");
    expect(liebana).toHaveTextContent("PRV002 · Proveedor de material");
    expect(msn).toHaveTextContent("3 · 2 obras");
    expect(liebana).toHaveTextContent("4.200,00 vencido");
    expect(table().getByRole("link", { name: "Montajes Steel Norte S.L." })).toHaveAttribute("href", "/dashboard/compras/proveedores/sup-msn");
  });

  it("filters by what is owed or past due, and by name or code; Todos shows those without orders too", async () => {
    renderScreen();
    const groups = within(screen.getByRole("group", { name: "Mostrar" }));
    await userEvent.click(groups.getByRole("button", { name: /Con vencidas/ }));
    expect(names()).toEqual(["Piedra de Liébana S.L."]);
    await userEvent.click(groups.getByRole("button", { name: /Todos/ }));
    expect(names()).toHaveLength(3);
    const search = screen.getByRole("searchbox", { name: "Nombre o código del proveedor" });
    await userEvent.type(search, "yesos");
    expect(names()).toEqual(["Yesos y Placas del Norte S.L."]);
    // One from before the codes shows none: just what it is.
    expect(table().getAllByRole("row")[1]).not.toHaveTextContent("PRV");
    await userEvent.clear(search);
    await userEvent.type(search, "prv002");
    expect(names()).toEqual(["Piedra de Liébana S.L."]);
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
