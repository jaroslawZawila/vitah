// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../../../../../messages/es.json";
import { lines } from "../../../../../../test/invoice-fixture";
import { DueBanner, ProjectFigures } from "./ProjectKpis";

const renderIn = (ui: React.ReactNode) =>
  render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      {ui}
    </NextIntlClientProvider>,
  );

describe("the project's Compras figures", () => {
  it("are three: contracted against the cost, the deviation and what was invoiced; what is paid is Gerencia's", () => {
    renderIn(<ProjectFigures summary={lines.summary} />);
    const kpis = within(screen.getByRole("region", { name: "Resumen de compras" }));
    // Without VAT, as compared with the budget's cost.
    expect(kpis.getByText("Contratado")).toBeInTheDocument();
    expect(kpis.getByText("Desviación")).toBeInTheDocument();
    expect(kpis.getByText("Facturado")).toBeInTheDocument();
    expect(kpis.queryByText(/sin IVA/)).not.toBeInTheDocument();
    expect(kpis.getByText("61.980,00 €")).toBeInTheDocument();
    expect(kpis.getByText("1 abono")).toBeInTheDocument();
    expect(kpis.queryByText(/Pagado/)).not.toBeInTheDocument();
    expect(kpis.queryByText(/Vencido/)).not.toBeInTheDocument();
  });

  it("warn of the obra's invoices past due or due within a week, and say nothing when there are none", () => {
    const { unmount } = renderIn(<DueBanner invoices={lines.dueAlerts} />);
    const due = screen.getByRole("status");
    expect(due).toHaveTextContent("2 facturas vencidas o que vencen en los próximos 7 días.");
    expect(within(due).getByRole("link", { name: /SOC-2026\/0912/ })).toHaveAttribute("href", "/dashboard/compras/facturas/inv-912");
    expect(due).toHaveTextContent("venció el 15 oct 2026");
    expect(within(due).getByRole("link", { name: "Ver vencimientos" })).toHaveAttribute("href", "/dashboard/compras/facturas");
    unmount();
    renderIn(<DueBanner invoices={[]} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
