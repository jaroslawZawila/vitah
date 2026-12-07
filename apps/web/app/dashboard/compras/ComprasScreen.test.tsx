// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PurchaseFlow, PurchaseFlowRow } from "@repo/core/contract";
import english from "../../../messages/en.json";
import messages from "../../../messages/es.json";
import { tenantPurchases } from "../../../test/purchasing-fixture";
import ComprasScreen from "./ComprasScreen";
import { parseFlowQuery } from "./list-query";

// Compras' one list (CV-02): its filters live in the URL, the screen replaces it and the server renders the page again.
const navigation = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace }),
  usePathname: () => "/dashboard/compras",
  useSearchParams: () => new URLSearchParams(navigation.search),
}));
vi.mock("../../actions/purchase-flow", () => ({ exportPurchaseFlow: vi.fn() }));
const actions = await import("../../actions/purchase-flow");

const row = (overrides: Partial<PurchaseFlowRow>): PurchaseFlowRow => ({
  source: "order",
  id: "x",
  projectId: "p-1",
  projectRef: "VTH-26-001",
  stage: "ordered",
  kind: "material",
  subcontractorId: "s-1",
  supplierName: "Perfiles Norte S.L.",
  subject: "Paneles",
  quoteId: null,
  offerCode: null,
  orderNumber: null,
  orderStatus: null,
  offers: 0,
  amountCents: null,
  requestedOn: null,
  stageOn: "2026-10-01",
  lateDays: null,
  ...overrides,
});

const rows: PurchaseFlowRow[] = [
  row({ source: "quote", id: "q-1", stage: "requested", subject: "EST · Estructura LSF", kind: "subcontract", requestedOn: "2026-10-20", stageOn: "2026-10-20", quoteId: "q-1" }),
  row({
    source: "quote",
    id: "q-2",
    projectId: "p-2",
    projectRef: "VTH-26-002",
    stage: "offer_received",
    subject: "CIM · Cimentación",
    supplierName: "Aceros Meseta S.L.",
    quoteId: "q-2",
    offers: 2,
    amountCents: 375_000,
    requestedOn: "2026-10-02",
    stageOn: "2026-10-09",
  }),
  row({
    id: "o-3",
    stage: "order_pending",
    orderNumber: 3,
    orderStatus: "pending",
    subject: "ENV-PRV002-003 · Envolvente",
    quoteId: "q-3",
    offerCode: "ENV-PRV002-003",
    amountCents: 900_000,
    requestedOn: "2026-10-02",
    stageOn: "2026-10-08",
  }),
  row({ id: "o-1", orderNumber: 1, orderStatus: "in_transit", amountCents: 120_050, lateDays: 7 }),
];

const flow: PurchaseFlow = {
  rows,
  paging: { page: 1, limit: 50, total: 4, pages: 1 },
  stageCounts: { all: 5, requested: 1, offer_received: 1, order_pending: 1, ordered: 1, cancelled: 1 },
  suppliers: [
    { id: "s-2", name: "Aceros Meseta S.L." },
    { id: "s-1", name: "Perfiles Norte S.L." },
  ],
  projects: [
    { id: "p-1", ref: "VTH-26-001", address: "Calle Mayor 1" },
    { id: "p-2", ref: "VTH-26-002", address: "Calle Sol 5" },
  ],
  today: "2026-10-17",
};

type Props = Partial<Parameters<typeof ComprasScreen>[0]>;

function renderScreen(props: Props = {}, search = "") {
  navigation.search = search;
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <ComprasScreen
        flow={flow}
        query={parseFlowQuery(Object.fromEntries(new URLSearchParams(search)))}
        summary={tenantPurchases.summary}
        canQuote
        canOrder
        canApprove
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

const table = () => within(screen.getByRole("table", { name: "Compras" }));
const replaced = () => navigation.replace.mock.lastCall?.[0];

beforeEach(() => {
  navigation.replace.mockReset();
  vi.mocked(actions.exportPurchaseFlow).mockReset().mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("ComprasScreen", () => {
  it("shows each purchase at its stage, linking to its request or its order", () => {
    renderScreen();
    expect(screen.getByRole("heading", { level: 1, name: "Compras" })).toBeInTheDocument();
    // The company's figures stay on top.
    expect(within(screen.getByRole("region", { name: "Resumen" })).getByText("486.910,00 €")).toBeInTheDocument();
    expect(table().getByRole("columnheader", { name: "Importe · sin IVA" })).toBeInTheDocument();

    const line = (name: string) => table().getByRole("link", { name }).closest("tr")!;
    const asked = line("EST · Estructura LSF");
    expect(within(asked).getByRole("link", { name: "EST · Estructura LSF" })).toHaveAttribute("href", "/dashboard/compras/ofertas/q-1");
    expect(within(asked).getByText("Solicitada")).toBeInTheDocument();
    expect(within(asked).getByText("Solicitud de oferta")).toBeInTheDocument();
    expect(within(asked).getByRole("link", { name: "VTH-26-001" })).toHaveAttribute("href", "/dashboard/projects/p-1/compras?vista=compras");

    const offered = line("CIM · Cimentación");
    expect(within(offered).getByText("Oferta recibida")).toBeInTheDocument();
    expect(within(offered).getByText("2 ofertas por decidir")).toBeInTheDocument();
    expect(within(offered).getByText("3.750,00 €")).toBeInTheDocument();
    expect(within(offered).getByText("solicitada el 2 oct 2026")).toBeInTheDocument();
    // The técnico approves where the obra's offers are compared.
    expect(within(offered).getByRole("link", { name: "Aprobar oferta" })).toHaveAttribute("href", "/dashboard/projects/p-2/compras?vista=ofertas");

    const pending = line("ENV-PRV002-003 · Envolvente");
    expect(within(pending).getByRole("link", { name: "ENV-PRV002-003 · Envolvente" })).toHaveAttribute("href", "/dashboard/projects/p-1/compras/o-3");
    expect(within(pending).getByText("Pedido en tramitación")).toBeInTheDocument();
    expect(within(pending).getByText("PED-003 · ENV-PRV002-003")).toBeInTheDocument();

    const placed = line("Paneles");
    expect(within(placed).getByText("En tránsito")).toBeInTheDocument();
    expect(within(placed).getByText("7 d tarde")).toBeInTheDocument();

    // Phones: the same purchases as cards.
    const cards = within(screen.getByRole("list", { name: "Compras" }));
    expect(cards.getAllByRole("listitem")).toHaveLength(4);
    expect(cards.getByRole("link", { name: "CIM · Cimentación" })).toHaveAttribute("href", "/dashboard/compras/ofertas/q-2");
    // One page holds them all: no pager.
    expect(screen.queryByRole("navigation", { name: "Páginas" })).not.toBeInTheDocument();
  });

  it("filters by stage, obra, supplier, kind, lateness and text in the URL, with each stage's count", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderScreen();
    const stages = within(screen.getByRole("group", { name: "Etapa" }));
    expect(stages.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Todas5",
      "Solicitada1",
      "Oferta recibida1",
      "Pedido en tramitación1",
      "Pedido1",
      "Cancelada1",
    ]);
    await userEvent.click(stages.getByRole("button", { name: /Oferta recibida/ }));
    expect(replaced()).toBe("/dashboard/compras?etapa=oferta");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Obra" }), "p-2");
    expect(replaced()).toBe("/dashboard/compras?obra=p-2");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Proveedor" }), "s-2");
    expect(replaced()).toBe("/dashboard/compras?proveedor=s-2");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Tipo" }), "subcontract");
    expect(replaced()).toBe("/dashboard/compras?tipo=subcontract");
    await userEvent.click(screen.getByRole("checkbox", { name: "Solo entregas con retraso" }));
    expect(replaced()).toBe("/dashboard/compras?retraso=1");
    await userEvent.type(screen.getByRole("searchbox"), "piedra");
    await act(() => vi.advanceTimersByTimeAsync(400));
    await waitFor(() => expect(replaced()).toBe("/dashboard/compras?q=piedra"));
  });

  it("pages through the list and says when nothing matches", () => {
    const { unmount } = renderScreen({ flow: { ...flow, paging: { page: 2, limit: 50, total: 141, pages: 3 } } }, "etapa=pedido&page=2");
    expect(within(screen.getByRole("navigation", { name: "Páginas" })).getByText("51–100 de 141")).toBeInTheDocument();
    unmount();
    renderScreen({ flow: { ...flow, rows: [], paging: { page: 1, limit: 50, total: 0, pages: 1 } } }, "etapa=cancelada");
    expect(screen.getByText("Ninguna compra con estos filtros.")).toBeInTheDocument();
  });

  it("starts a request for an offer or an order by hand, on the obra filtered", () => {
    renderScreen({}, "obra=p-2");
    expect(screen.getByRole("link", { name: "Nueva solicitud de oferta" })).toHaveAttribute("href", "/dashboard/compras/ofertas/nueva?obra=p-2");
    expect(screen.getByRole("link", { name: "Nuevo pedido" })).toHaveAttribute("href", "/dashboard/projects/p-2/compras/nuevo");
  });

  it("asks for an obra before an order, and shows only what the role may start", () => {
    const { unmount } = renderScreen();
    expect(screen.getByRole("button", { name: "Nuevo pedido" })).toBeDisabled();
    expect(screen.getByText("Elige una obra en el filtro para crear un pedido.")).toBeInTheDocument();
    unmount();
    // Administración asks for offers; the técnico orders and approves.
    renderScreen({ canOrder: false, canApprove: false });
    expect(screen.getByRole("link", { name: "Nueva solicitud de oferta" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nuevo pedido" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Aprobar oferta" })).not.toBeInTheDocument();
  });

  it("exports every purchase the filters keep, not just the page", async () => {
    vi.mocked(actions.exportPurchaseFlow).mockResolvedValue(rows);
    const created = vi.fn(() => "blob:csv");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    renderScreen({}, "etapa=pedido&q=paneles&page=2");
    await userEvent.click(screen.getByRole("button", { name: "Exportar CSV" }));
    await waitFor(() => expect(created).toHaveBeenCalled());
    expect(actions.exportPurchaseFlow).toHaveBeenCalledWith({ stage: "ordered", projectId: "", supplierId: "", kind: "all", late: "", q: "paneles" });
  });

  it("is one obra's list in its Compras tab: no obra filter or column, nor the company's figures", () => {
    renderScreen(
      { summary: null, project: { id: "p-1", eyebrow: <span className="eyebrow">VTH-26-001</span> } },
      "vista=compras&obra=p-1",
    );
    expect(screen.getByRole("heading", { level: 1, name: "Ofertas y pedidos" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Obra" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Resumen" })).not.toBeInTheDocument();
    expect(table().queryByRole("link", { name: "VTH-26-001" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ofertas y pedidos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Nuevo pedido" })).toHaveAttribute("href", "/dashboard/projects/p-1/compras/nuevo");
    expect(screen.getByRole("link", { name: "Nueva solicitud de oferta" })).toHaveAttribute("href", "/dashboard/compras/ofertas/nueva?obra=p-1");
  });

  it("says plainly that a project's list is empty: its own obra is no filter", () => {
    renderScreen(
      { summary: null, flow: { ...flow, rows: [] }, project: { id: "p-1", eyebrow: <span className="eyebrow">VTH-26-001</span> } },
      "vista=compras&obra=p-1",
    );
    expect(screen.getByText("Todavía no hay compras.")).toBeInTheDocument();
    expect(english.purchasing.flow.none).toBe("No purchases yet.");
  });
});
