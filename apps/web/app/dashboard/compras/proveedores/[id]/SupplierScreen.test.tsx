// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupplierPurchasing } from "@repo/core/contract";
import messages from "../../../../../messages/es.json";
import { supplierItem, supplierPurchasing } from "../../../../../test/supplier-fixture";
import SupplierScreen from "./SupplierScreen";

const navigation = vi.hoisted(() => ({ search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

function renderScreen({
  purchasing = supplierPurchasing,
  search = "",
  children,
}: { purchasing?: SupplierPurchasing; search?: string; children?: React.ReactNode } = {}) {
  navigation.search = search;
  window.history.replaceState(null, "", `/dashboard/compras/proveedores/sup-msn${search ? `?${search}` : ""}`);
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <SupplierScreen purchasing={purchasing}>{children}</SupplierScreen>
    </NextIntlClientProvider>,
  );
}

const section = (name: RegExp | string) => within(screen.getByRole("region", { name }));

beforeEach(() => {
  navigation.search = "";
});

describe("SupplierScreen", () => {
  it("heads the page with its code, type and documentation, and where its data and documents are changed", () => {
    renderScreen();
    expect(screen.getByRole("heading", { level: 1, name: "Montajes Steel Norte S.L." })).toBeInTheDocument();
    expect(screen.getByText("PRV001")).toBeInTheDocument();
    expect(screen.getByText("Documentos: 2 caducados")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ficha en Subcontratas" })).toHaveAttribute("href", "/dashboard/subcontratas/empresas/sup-msn");
    expect(screen.getByRole("link", { name: "Editar datos" })).toHaveAttribute("href", "/dashboard/subcontratas/empresas/sup-msn/editar");
    expect(screen.getByRole("link", { name: "Subir documento" })).toHaveAttribute("href", "/dashboard/subcontratas/empresas/sup-msn?tab=documentos");
    const nav = within(screen.getByRole("navigation", { name: "En esta página" }));
    expect(nav.getByRole("link", { name: "Resumen y datos" })).toHaveAttribute("href", "#summary");
    expect(nav.getByRole("link", { name: /^Contrataciones\s*1$/ })).toHaveAttribute("href", "#contracts");
    expect(nav.getByRole("link", { name: /^Documentación\s*6$/ })).toHaveAttribute("href", "#documentation");
    expect(nav.getByRole("link", { name: /^Facturas y pagos\s*1$/ })).toHaveAttribute("href", "#invoices");
    expect(screen.getByRole("link", { name: /Volver/ })).toHaveAttribute("href", "/dashboard/compras/proveedores");
    expect(screen.getByRole("link", { name: "Todos sus pedidos en Ofertas y pedidos" })).toHaveAttribute(
      "href",
      "/dashboard/compras?proveedor=sup-msn",
    );
  });

  it("tells terms its orders don't set from a supplier with no orders", () => {
    const terms = { paymentDays: [], retentionBp: [], vatKinds: [] };
    const withOrders = (orders: number) => ({
      ...supplierPurchasing,
      supplier: supplierItem({ orders }),
      profile: { ...supplierPurchasing.profile, terms },
    });
    const { unmount } = renderScreen({ purchasing: withOrders(3) });
    expect(screen.getAllByText("Sin definir")).toHaveLength(3);
    expect(screen.queryByText("Sin pedidos todavía")).not.toBeInTheDocument();
    unmount();

    renderScreen({ purchasing: withOrders(0) });
    expect(screen.getAllByText("Sin pedidos todavía")).toHaveLength(3);
    expect(screen.queryByText("Sin definir")).not.toBeInTheDocument();
  });

  it("offers no changes to who can't make them, and no documentation for a material supplier", () => {
    renderScreen({
      purchasing: {
        ...supplierPurchasing,
        supplier: supplierItem({ suppliesOnly: true, docs: null }),
        documentation: null,
        canManage: false,
      },
    });
    expect(screen.queryByRole("link", { name: "Editar datos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Subir documento" })).not.toBeInTheDocument();
    expect(screen.getByText("No aplica (sin CAE)")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Documentación" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Documentación/ })).not.toBeInTheDocument();
  });

  it("sums up its figures, only the one with VAT marked, and shows its data, terms and bank accounts", () => {
    renderScreen({ children: <p>Cuentas bancarias del proveedor</p> });
    expect(section("Resumen y datos").getByText("Cuentas bancarias del proveedor")).toBeInTheDocument();
    const figures = section("Resumen");
    expect(figures.getByText("Contratado").parentElement).toHaveTextContent("87.000,00 €3 pedidos en 2 obras");
    // The closed line's deviation: contracted − budgeted cost.
    expect(figures.getByText("Desviación").parentElement).toHaveTextContent("+7.000,00 €En 1 partida cerrada solo suya · sobrecoste");
    expect(figures.getByText("Facturado").parentElement).toHaveTextContent("60.000,00 €Pagado 42.000,00 €");
    expect(figures.getByText("Pendiente de pago · IVA incl.").parentElement).toHaveTextContent(
      "13.500,00 €Nada vencidoRetenido 3.000,00 € hasta fin de garantía",
    );

    const data = section("Datos del proveedor");
    expect(data.getByText("Registrado el 14 mar 2026")).toBeInTheDocument();
    expect(data.getByText("CIF / NIF").nextElementSibling).toHaveTextContent("B39123450");
    expect(data.getByText("Domicilio").nextElementSibling).toHaveTextContent("Polígono Raos 4 · 39600 Maliaño (Cantabria)");
    expect(data.getByText("Persona de contacto").nextElementSibling).toHaveTextContent("Lucía Álvarez600 11 22 33");
    expect(data.getByText("Condiciones de pago").nextElementSibling).toHaveTextContent("30 días");
    expect(data.getByText("IVA").nextElementSibling).toHaveTextContent("Inversión del sujeto pasivo");
    expect(data.getByText("Retención de garantía").nextElementSibling).toHaveTextContent("5 %");
    expect(data.getByText("Razón social").nextElementSibling).toHaveTextContent("Montajes Steel Norte S.L.");
  });

  it("folds each budget line open on its milestones, invoices, proofs and documents, kept in the URL", async () => {
    renderScreen();
    const contracts = section("Contrataciones en VTH-26-001");
    expect(contracts.getByText(/Cliente: Marta García Ortiz/)).toBeInTheDocument();
    const line = contracts.getByRole("button", { name: /03\.01 · Estructura LSF/ });
    expect(line).toHaveTextContent("PED-004 · Subcontrato · 3 hitos");
    expect(line).toHaveTextContent("+7.000,00");
    expect(line).toHaveAttribute("aria-expanded", "false");
    expect(contracts.queryByRole("table")).not.toBeInTheDocument();

    await userEvent.click(line);
    expect(line).toHaveAttribute("aria-expanded", "true");
    expect(window.location.search).toBe("?abierto=lin-0301");
    const milestones = within(contracts.getByRole("table", { name: "Hitos de PED-004" }));
    const rows = milestones.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]!.textContent)).toEqual([
      "1 · Inicio de fabricación",
      "2 · Entrega en obra",
      "3 · Fin de montaje",
    ]);
    expect(within(rows[0]!).getByRole("link", { name: "Justificante · 28 jul 2026" })).toHaveAttribute(
      "href",
      "/api/v1/purchases/payments/pay-1/file",
    );
    // A payment without its proof is still listed; a milestone partly paid says how much is left.
    expect(rows[1]).toHaveTextContent("Pago · 5 oct 2026");
    expect(rows[1]).toHaveTextContent("Pagado 15.000,00 · pendiente 13.500,00");
    expect(within(rows[1]!).getByRole("link", { name: "MSN-2026/148" })).toHaveAttribute("href", "/dashboard/compras/facturas/inv-148");
    expect(rows[2]).toHaveTextContent("Contratado");
    expect(contracts.getByRole("link", { name: /PED-004 · Estructura Steel Frame/ })).toHaveAttribute(
      "href",
      "/dashboard/projects/p-1/compras/order-4",
    );
    expect(contracts.getByRole("link", { name: /Contrato firmado/ })).toHaveAttribute(
      "href",
      "/api/v1/purchases/order-4/documents/doc-1?versionId=ver-2",
    );
    expect(contracts.getByText("Por facturar").nextElementSibling).toHaveTextContent("27.000,00 €");

    await userEvent.click(line);
    expect(line).toHaveAttribute("aria-expanded", "false");
    expect(window.location.search).toBe("");
  });

  it("lists after the milestones an invoice registered before the schedule, with its proof", () => {
    const obra = supplierPurchasing.contracts[0]!;
    const line = obra.lines[0]!;
    const order = line.orders[0]!;
    renderScreen({
      search: "abierto=lin-0301",
      purchasing: {
        ...supplierPurchasing,
        contracts: [
          {
            ...obra,
            lines: [
              {
                ...line,
                orders: [
                  {
                    ...order,
                    invoices: [...order.invoices, { id: "inv-090", number: "MSN-2026/090", state: "paid", issuedOn: "2026-05-30", baseCents: 500_000 }],
                    payments: [...order.payments, { id: "pay-0", invoiceId: "inv-090", paidOn: "2026-06-15", amountCents: 500_000, hasProof: true }],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const rows = within(screen.getByRole("table", { name: "Hitos de PED-004" })).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);
    expect(within(rows[3]!).getByRole("link", { name: "MSN-2026/090" })).toHaveAttribute("href", "/dashboard/compras/facturas/inv-090");
    expect(within(rows[3]!).getByRole("link", { name: "Justificante · 15 jun 2026" })).toHaveAttribute(
      "href",
      "/api/v1/purchases/payments/pay-0/file",
    );
  });

  it("opens the lines the URL names", () => {
    renderScreen({ search: "abierto=lin-0301" });
    expect(screen.getByRole("button", { name: /03\.01/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("says so when it has no contract yet", () => {
    renderScreen({ purchasing: { ...supplierPurchasing, contracts: [] } });
    expect(section("Contrataciones por partida").getByText(/Todavía no tiene pedidos contratados/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Contrataciones\s*0$/ })).toBeInTheDocument();
  });

  it("filters its documentation by obra, state and text, in the URL", async () => {
    renderScreen();
    const docs = section("Documentación");
    const company = () => within(docs.getByRole("table", { name: "De la empresa" }));
    const names = () => company().getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0]!.textContent);
    expect(names()).toEqual([
      "Certificado AEAT de contratistas",
      "Certificado TGSS al corriente",
      "Evaluación de riesgos y planificación preventiva",
      "Adhesión al Plan de Seguridad y SaludExclusivo de esta obra",
    ]);
    const aeat = company().getAllByRole("row")[1]!;
    expect(aeat).toHaveTextContent("3 feb 2027");
    expect(aeat).toHaveTextContent("Todas (2)");
    expect(aeat).toHaveTextContent("2 versiones");
    expect(within(aeat).getByRole("link", { name: "Ver" })).toHaveAttribute("href", "/api/v1/subcontractors/sup-msn/versions/v-1");
    expect(within(aeat).getByRole("link", { name: "Gestionar" })).toHaveAttribute(
      "href",
      "/dashboard/subcontratas/empresas/sup-msn?tab=documentos",
    );
    expect(docs.getByText("Mostrando 6 de 6")).toBeInTheDocument();
    const workers = within(docs.getByRole("table", { name: "Trabajadores" }));
    expect(workers.getAllByRole("row")[2]).toHaveTextContent("Caducado: Aptitud médica");

    const states = within(docs.getByRole("group", { name: "Estado" }));
    await userEvent.click(states.getByRole("button", { name: /Caducados/ }));
    expect(names()).toEqual(["Certificado TGSS al corriente"]);
    expect(workers.getAllByRole("row").slice(1)).toHaveLength(1);
    expect(docs.getByText("Mostrando 2 de 6")).toBeInTheDocument();
    expect(window.location.search).toBe("?estado=expired");

    await userEvent.click(docs.getByRole("button", { name: "Quitar filtros" }));
    // The other obra's adhesion leaves; the company's own documents count on every obra.
    await userEvent.selectOptions(docs.getByRole("combobox", { name: "Obra" }), "p-1");
    expect(names()).toHaveLength(3);
    expect(window.location.search).toBe("?obra=p-1");

    await userEvent.type(docs.getByRole("searchbox", { name: "Documento o trabajador" }), "rubén");
    expect(docs.getByText("Ningún documento de la empresa con estos filtros.")).toBeInTheDocument();
    expect(within(docs.getByRole("table", { name: "Trabajadores" })).getAllByRole("row").slice(1)).toHaveLength(1);
  });

  it("restores the documentation's filters from the URL", () => {
    renderScreen({ search: "estado=pending&buscar=riesgos" });
    const docs = section("Documentación");
    expect(within(docs.getByRole("table", { name: "De la empresa" })).getAllByRole("row")).toHaveLength(2);
    expect(docs.getByText("Ningún trabajador con estos filtros.")).toBeInTheDocument();
  });

  it("lists its invoices and payments", () => {
    renderScreen();
    const invoices = section(/Facturas y pagos/);
    expect(invoices.getAllByRole("link", { name: "MSN-2026/148" }).length).toBeGreaterThan(0);
    expect(invoices.getAllByText("15.000,00").length).toBeGreaterThan(0);
  });
});
