// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/es.json";
import { obra } from "../../../../../test/obra-fixture";
import HitosScreen from "./HitosScreen";

vi.mock("../../../../actions/obra", () => ({ savePlanAction: vi.fn(), setHitoSalesStateAction: vi.fn() }));
const actions = await import("../../../../actions/obra");

function renderScreen(props: Partial<Parameters<typeof HitosScreen>[0]> = {}) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <HitosScreen projectId="p-1" obra={obra} canManage {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(actions.savePlanAction).mockReset().mockResolvedValue({ success: true });
  vi.mocked(actions.setHitoSalesStateAction).mockReset().mockResolvedValue({ success: true });
});

describe("HitosScreen", () => {
  it("shows what is collected, due and to invoice, and each hito with its state, invoice, collected and outstanding", () => {
    renderScreen();

    expect(screen.getByRole("heading", { name: "Ventas" })).toBeInTheDocument();
    expect(screen.getAllByText("Cobrado")[0]!.parentElement).toHaveTextContent("53.784,60 €");
    const invoiced = screen.getByText("Facturado, pendiente de cobro").parentElement!;
    expect(within(invoiced).getByText("67.230,75 €")).toBeInTheDocument();
    expect(screen.getByText("H3 · vence el 1 oct 2026")).toBeInTheDocument();

    const table = within(screen.getByRole("table", { name: "Ventas" }));
    const link = table.getByRole("link", { name: "Envolvente estanca" });
    expect(link).toHaveAttribute("href", "/dashboard/projects/p-1/payments/hito-h4");
    const row = link.closest("[role=row]") as HTMLElement;
    expect(within(row).getByText("13 %")).toBeInTheDocument();
    // The técnico's selector, while its invoice isn't registered.
    expect(within(row).getByRole("combobox", { name: "Estado de H4 en Ventas" })).toHaveValue("pending");
    expect(within(row).queryByText(/Comprobaciones/)).not.toBeInTheDocument();
    expect(within(row).getByText("69 % listo")).toBeInTheDocument();

    const h3 = table.getByRole("link", { name: "Estructura Steel Frame" }).closest("[role=row]") as HTMLElement;
    expect(within(h3).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(h3).getByText("Factura emitida")).toBeInTheDocument();
    expect(within(h3).getByText("Vence 1 oct 2026")).toBeInTheDocument();
    expect(within(h3).getByRole("link", { name: "PDF" })).toHaveAttribute("href", "/api/v1/projects/p-1/hitos/hito-h3/files/invoice");
    // Collected and outstanding without VAT, like every amount under Proyectos: H3 owes its whole amount.
    expect(table.getByRole("columnheader", { name: "Cobrado" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("IVA");
    expect(within(h3).getAllByText("67.230,75 €")).toHaveLength(2);
    const h0 = table.getByRole("link", { name: "Señal de reserva" }).closest("[role=row]") as HTMLElement;
    expect(within(h0).getByText("Cobrado")).toBeInTheDocument();
    expect(within(h0).getAllByText("22.410,25 €")).toHaveLength(2);
    // The fixture's plan adds up to 40 %.
    expect(screen.getByText("Los porcentajes suman 40 %, no el 100 %.")).toBeInTheDocument();
  });

  it("puts a hito on Administración's list, and back, with the selector", async () => {
    renderScreen();
    const table = within(screen.getByRole("table", { name: "Ventas" }));
    await userEvent.selectOptions(table.getByRole("combobox", { name: "Estado de H4 en Ventas" }), "requested");
    expect(actions.setHitoSalesStateAction).toHaveBeenCalledWith("p-1", "hito-h4", { state: "requested" });
  });

  it("names a hito whose chapters are finished «sin facturar», in the selector and as a viewer's pill", () => {
    const reached = obra.hitos.map((h) => (h.code === "H4" ? { ...h, milestoneState: "reached" as const } : h));
    const { unmount } = renderScreen({ obra: { ...obra, hitos: reached } });
    const selector = within(screen.getByRole("table", { name: "Ventas" })).getByRole("combobox", { name: "Estado de H4 en Ventas" });
    expect(within(selector).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Hito alcanzado, sin facturar",
      "Hito alcanzado y facturar",
    ]);
    unmount();

    renderScreen({ obra: { ...obra, hitos: reached }, canManage: false });
    expect(within(screen.getByRole("table", { name: "Ventas" })).getByText("Hito alcanzado, sin facturar")).toBeInTheDocument();
  });

  it("shows why the selector failed", async () => {
    vi.mocked(actions.setHitoSalesStateAction).mockResolvedValue({ error: "already_invoiced" });
    renderScreen();
    const table = within(screen.getByRole("table", { name: "Ventas" }));
    await userEvent.selectOptions(table.getByRole("combobox", { name: "Estado de H4 en Ventas" }), "requested");
    expect(await screen.findByRole("alert")).toHaveTextContent("La factura del hito ya está registrada");
  });

  it("gives phones a card per hito: its name the link, then its state and the plan's total", () => {
    const requested = obra.hitos.map((h) =>
      h.code === "H4" ? { ...h, salesState: "requested" as const, invoiceRequestedAt: "2026-10-17T10:00:00.000Z" } : h,
    );
    renderScreen({ obra: { ...obra, hitos: requested } });

    const cards = within(screen.getByRole("list", { name: "Ventas" }));
    expect(cards.getAllByRole("listitem")).toHaveLength(obra.hitos.length);
    const link = cards.getByRole("link", { name: "Envolvente estanca" });
    expect(link).toHaveAttribute("href", "/dashboard/projects/p-1/payments/hito-h4");
    const h4 = link.closest("li")!;
    expect(within(h4).getByText("13 %")).toBeInTheDocument();
    expect(within(h4).getByText("58.266,65 €")).toBeInTheDocument();
    expect(within(h4).getByText("Vivienda cerrada al agua y al aire")).toBeInTheDocument();
    expect(within(h4).getByRole("combobox", { name: "Estado de H4 en Ventas" })).toHaveValue("requested");
    expect(within(h4).getByText("En la lista para facturar desde el 17 oct 2026")).toBeInTheDocument();

    const h3 = cards.getByRole("link", { name: "Estructura Steel Frame" }).closest("li")!;
    expect(within(h3).getByText("Vence 1 oct 2026")).toBeInTheDocument();
    expect(screen.getAllByText("TOTAL PLAN H0–H9")).toHaveLength(2);
  });

  it("keeps a viewer's cards whole links, without the selector", () => {
    renderScreen({ canManage: false });
    const cards = within(screen.getByRole("list", { name: "Ventas" }));
    expect(cards.getByRole("link", { name: "Envolvente estanca" })).toHaveClass("after:absolute", "after:inset-0");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("edits the plan's % and chapters", async () => {
    renderScreen();

    await userEvent.click(screen.getByRole("button", { name: "Editar % y capítulos" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Editar % y capítulos" }));
    const pct = dialog.getByLabelText("% de H4");
    await userEvent.clear(pct);
    await userEvent.type(pct, "14");
    const chapters = dialog.getByLabelText("Capítulos de H4");
    await userEvent.clear(chapters);
    await userEvent.type(chapters, "05, 07,10");
    await userEvent.click(dialog.getByRole("button", { name: "Guardar plan" }));

    // Only what changed, saved in one go.
    expect(actions.savePlanAction).toHaveBeenCalledWith("p-1", [
      { id: "hito-h4", pctBp: 1400, chapterCodes: ["05", "07", "10"] },
    ]);
  });

  it("is read-only for viewers", () => {
    renderScreen({ canManage: false });
    expect(screen.queryByRole("button", { name: "Editar % y capítulos" })).not.toBeInTheDocument();
  });
});
