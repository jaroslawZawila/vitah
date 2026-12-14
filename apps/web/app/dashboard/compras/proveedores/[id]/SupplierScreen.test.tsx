// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../../../../messages/es.json";
import { supplierPurchasing } from "../../../../../test/supplier-fixture";
import SupplierScreen from "./SupplierScreen";

describe("SupplierScreen", () => {
  it("shows the supplier's figures, its orders, invoices and payments, with its ficha", () => {
    render(
      <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
        <SupplierScreen purchasing={supplierPurchasing} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Montajes Steel Norte S.L." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ficha en Subcontratas" })).toHaveAttribute("href", "/dashboard/subcontratas/empresas/sup-msn");
    expect(screen.getByText(/PRV001 ·/)).toBeInTheDocument();
    const figures = within(screen.getByRole("region", { name: "Resumen" }));
    expect(figures.getByText("3 pedidos en 2 obras")).toBeInTheDocument();
    // Two groups, each under its VAT basis: what is compared with the cost, and what Administration pays.
    const cost = within(figures.getByRole("region", { name: "Frente al coste · sin IVA" }));
    expect(cost.getByText("Contratado").parentElement).toHaveTextContent("87.000,00 €");
    expect(cost.getByText("Facturado").parentElement).toHaveTextContent("60.000,00 €");
    expect(cost.getByText("Pagado").parentElement).toHaveTextContent("42.000,00 €");
    const payable = within(figures.getByRole("region", { name: "Lo que paga Administración · IVA incl." }));
    expect(payable.getByText("Pendiente de pago").parentElement).toHaveTextContent("13.500,00 €");
    expect(payable.getByText("Retenciones").parentElement).toHaveTextContent("3.000,00 €");
    expect(cost.queryByText("Pendiente de pago")).not.toBeInTheDocument();

    const orders = within(screen.getByRole("region", { name: /Pedidos/ }));
    expect(orders.getAllByRole("link", { name: "PED-004" })[0]).toHaveAttribute("href", "/dashboard/projects/p-1/compras/order-4");
    expect(within(screen.getByRole("region", { name: /Facturas/ })).getAllByRole("link", { name: "MSN-2026/148" })).toHaveLength(2);
    expect(within(screen.getByRole("region", { name: /Pagos/ })).getAllByText("15.000,00")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /Volver/ })).toHaveAttribute("href", "/dashboard/compras/proveedores");
  });
});
