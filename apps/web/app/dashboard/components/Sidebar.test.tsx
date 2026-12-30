// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/es.json";
import type { PurchasingCounts, SubcontractorCounts } from "@repo/core/contract";
import Sidebar from "./Sidebar";

const navigation = { pathname: "/dashboard/projects", params: {} as { id?: string } };
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useParams: () => navigation.params,
}));
const onLanguageChange = vi.fn(async () => ({}));
const onPasswordChange = vi.fn(async (form: FormData) => {
  void form;
  return { success: true };
});
const onSignOut = vi.fn(async () => {});

/** Next only sets `id` on `projects/[id]` routes. */
function renderAt(
  pathname: string,
  isAdmin = true,
  subcontractors: SubcontractorCounts | null = null,
  purchases: PurchasingCounts | null = null,
) {
  navigation.pathname = pathname;
  navigation.params = /^\/dashboard\/projects\/(?!new$)[^/]+/.test(pathname)
    ? { id: pathname.split("/")[3] }
    : {};
  return render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <Sidebar
        name="Laura"
        email="laura@vitah.es"
        isAdmin={isAdmin}
        subcontractors={subcontractors}
        purchases={purchases}
        language="es"
        onLanguageChange={onLanguageChange}
        onPasswordChange={onPasswordChange}
        onSignOut={onSignOut}
      />
    </NextIntlClientProvider>,
  );
}

const projectTabs = () => screen.queryByRole("list", { name: "Secciones del proyecto" });

describe("Sidebar", () => {
  it("shows the main sections, admin ones only to admins", () => {
    renderAt("/dashboard/projects", false);

    expect(screen.getByRole("link", { name: /Proyectos/ })).toHaveAttribute(
      "href",
      "/dashboard/projects",
    );
    expect(screen.queryByRole("link", { name: /Clientes/ })).not.toBeInTheDocument();
  });

  it("has no project tabs outside a project", () => {
    renderAt("/dashboard/projects");
    expect(projectTabs()).not.toBeInTheDocument();
  });

  it("has no project tabs on the new-project wizard", () => {
    renderAt("/dashboard/projects/new");
    expect(projectTabs()).not.toBeInTheDocument();
  });

  it.each([
    ["/dashboard/projects/p-1", "General"],
    ["/dashboard/projects/p-1/obra", "Obra"],
    ["/dashboard/projects/p-1/obra/avance/05", "Obra"],
    ["/dashboard/projects/p-1/obra/fotos", "Obra"],
    ["/dashboard/projects/p-1/budget", "Presupuesto"],
    ["/dashboard/projects/p-1/compras", "Compras"],
    ["/dashboard/projects/p-1/compras/o-1/editar", "Compras"],
    ["/dashboard/projects/p-1/payments", "Ventas"],
    ["/dashboard/projects/p-1/payments/h-4", "Ventas"],
    ["/dashboard/projects/p-1/documents", "Documentos"],
  ])("opens the project's tabs on %s", (pathname, current) => {
    renderAt(pathname);

    const tabs = within(projectTabs()!);
    expect(tabs.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["General", "/dashboard/projects/p-1"],
      ["Presupuesto", "/dashboard/projects/p-1/budget"],
      ["Obra", "/dashboard/projects/p-1/obra"],
      ["Compras", "/dashboard/projects/p-1/compras"],
      ["Ventas", "/dashboard/projects/p-1/payments"],
      ["Documentos", "/dashboard/projects/p-1/documents"],
      ["Garantía", "/dashboard/projects/p-1/garantia"],
    ]);
    expect(tabs.getByRole("link", { current: "page" })).toHaveTextContent(current);
  });

  it("starts a project's tabs with the way back to the project list, on the phone's top bar only", () => {
    renderAt("/dashboard/projects/p-1/obra");
    const back = screen.getByRole("link", { name: "Volver a Proyectos" });
    expect(back).toHaveAttribute("href", "/dashboard/projects");
    expect(back).toHaveClass("lg:hidden");
    // It gives way to a page's own "← Volver", like the project layout's link.
    expect(back.className).toContain("[:root:has([data-back-link])_&]:hidden");
    // Before the tabs, outside their list.
    expect(within(projectTabs()!).queryByRole("link", { name: "Volver a Proyectos" })).not.toBeInTheDocument();
    expect(back.compareDocumentPosition(projectTabs()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["/dashboard/projects", false],
    ["/dashboard/projects/new", false],
    ["/dashboard/clients", false],
    ["/dashboard/projects/p-1/budget", true],
    ["/dashboard/subcontratas/empresas", true],
    ["/dashboard/compras/facturas", true],
    ["/dashboard/gerencia/remesas", true],
    ["/dashboard/ventas/facturas", true],
  ])("on %s, the phone's top bar keeps room for a second row: %s", (pathname, second) => {
    const { container } = renderAt(pathname);
    // The bar makes room for whatever marks itself as its second row (`has-[[data-sub-row]]`).
    expect(container.querySelector("aside")!.className).toContain("max-lg:has-[[data-sub-row]]:pb-[52px]");
    expect(container.querySelector("aside [data-sub-row]") !== null).toBe(second);
  });

  it.each([
    ["/dashboard/projects/p-1/obra", /^Proyectos/],
    ["/dashboard/ventas/clientes", /^Ventas/],
    ["/dashboard/subcontratas/trabajadores", /^Subcontratas/],
    ["/dashboard/compras/facturas", /^Compras/],
    ["/dashboard/gerencia/pagos", /^Gerencia/],
  ])("marks the section of %s, for the phone's top bar to scroll it into view", (pathname, name) => {
    renderAt(pathname);
    const sections = within(screen.getByRole("navigation"));
    const marked = sections.getAllByRole("link").filter((link) => link.hasAttribute("data-active"));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveAccessibleName(name);
  });

  it("scrolls the section the user is in into view when the top bar is narrower than its sections", () => {
    const widths = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(600);
    const client = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const rects = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const left = this.tagName === "NAV" ? 0 : this.hasAttribute("data-active") ? 450 : 0;
      const width = this.tagName === "NAV" ? 300 : 100;
      return { left, right: left + width, width, top: 0, bottom: 44, height: 44, x: left, y: 0, toJSON: () => ({}) };
    });
    try {
      renderAt("/dashboard/compras");
      // Centred: 450 − 0 − (300 − 100) / 2.
      expect(screen.getByRole("navigation").scrollLeft).toBe(350);
    } finally {
      widths.mockRestore();
      client.mockRestore();
      rects.mockRestore();
    }
  });

  it("shows the avatar alone on the phone's top bar, its menu saying who is signed in", async () => {
    renderAt("/dashboard/projects");
    const [phone, desktop] = screen.getAllByRole("button", { name: /Ajustes/ });
    expect(phone).toHaveClass("lg:hidden");
    expect(phone).not.toHaveTextContent("laura@vitah.es");
    expect(desktop).toHaveTextContent("laura@vitah.es");

    fireEvent.click(phone!);
    const menu = await screen.findByRole("menu");
    expect(menu).toHaveTextContent("Laura");
    expect(menu).toHaveTextContent("laura@vitah.es");
  });

  it("lists no sections under Proyectos: the project list filters by budget and obra instead", () => {
    renderAt("/dashboard/projects");
    expect(screen.getByRole("link", { name: "Proyectos" })).toHaveAttribute("href", "/dashboard/projects");
    expect(projectTabs()).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Presupuestos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Compras de obra" })).not.toBeInTheDocument();
  });

  it("orders the sections Proyectos · Compras · Ventas · Gerencia · Usuarios, then Subcontratas under Red", () => {
    const sectionNames = () =>
      within(screen.getByRole("navigation"))
        .getAllByRole("link")
        .map((link) => link.textContent);
    const { unmount } = renderAt("/dashboard/projects", true);
    expect(sectionNames()).toEqual(["Proyectos", "Compras", "Ventas", "Gerencia", "Usuarios", "Subcontratas"]);
    // "Red" heads Subcontratas alone now.
    const red = screen.getByText("Red");
    expect(red.compareDocumentPosition(screen.getByRole("link", { name: "Usuarios" })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(red.compareDocumentPosition(screen.getByRole("link", { name: "Subcontratas" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    // Who is not an admin has no Usuarios; the rest is everyone's (Clientes is a page of Ventas now).
    renderAt("/dashboard/projects", false);
    expect(sectionNames()).toEqual(["Proyectos", "Compras", "Ventas", "Gerencia", "Subcontratas"]);
  });

  it("badges Ventas with the hitos to invoice and the corrections not seen", () => {
    navigation.pathname = "/dashboard/projects";
    navigation.params = {};
    render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <Sidebar
          name="Laura"
          email="laura@vitah.es"
          isAdmin={false}
          sales={{ toInvoice: 2, withdrawn: 1 }}
          language="es"
          onLanguageChange={onLanguageChange}
          onPasswordChange={onPasswordChange}
          onSignOut={onSignOut}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("link", { name: /^Ventas/ })).toHaveTextContent("3 · 3 avisos en Ventas");
    expect(screen.queryByRole("list", { name: "Secciones de ventas" })).not.toBeInTheDocument();
  });

  it("lists Facturas y cobros and Clientes under Ventas, as Compras its pages, and no Contratos", () => {
    renderAt("/dashboard/ventas/clientes/c-1");
    const sections = within(screen.getByRole("list", { name: "Secciones de ventas" }));
    expect(sections.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Facturas y cobros", "/dashboard/ventas/facturas"],
      ["Clientes", "/dashboard/ventas/clientes"],
    ]);
    expect(sections.getByRole("link", { name: "Clientes" })).toHaveAttribute("aria-current", "page");
    expect(sections.getByRole("link", { name: "Facturas y cobros" })).not.toHaveAttribute("aria-current");
  });

  it("has the company-wide Compras for every staff member", () => {
    renderAt("/dashboard/projects", false);
    const link = screen.getByRole("link", { name: "Compras" });
    expect(link).toHaveAttribute("href", "/dashboard/compras");
    expect(link).not.toHaveAttribute("aria-current");
  });

  it("opens Compras on its one list, then Facturas and Proveedores with their counts", () => {
    renderAt("/dashboard/compras", true, null, { requests: 2, orders: 58, invoices: 9, payments: 4, suppliers: 12, dueAttention: 3 });
    const sections = within(screen.getByRole("list", { name: "Secciones de compras" }));
    // The old Solicitudes de oferta, Solicitudes and Pedidos are the one list now (CV-02); Pagos and Remesas are Gerencia's.
    expect(sections.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Ofertas y pedidos", "/dashboard/compras"],
      ["Facturas9", "/dashboard/compras/facturas"],
      ["Proveedores12", "/dashboard/compras/proveedores"],
    ]);
    expect(sections.getByRole("link", { name: "Ofertas y pedidos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /^Compras/ })).toHaveTextContent("3 · 3 facturas vencidas o por vencer");
    expect(screen.queryByRole("list", { name: "Secciones de gerencia" })).not.toBeInTheDocument();
  });

  it("lists Pagos and Remesas under Gerencia, with the payments' count, and marks the one the user is on", () => {
    const counts = { requests: 0, orders: 58, invoices: 9, payments: 4, suppliers: 12, dueAttention: 3 };
    const { unmount } = renderAt("/dashboard/gerencia/pagos", true, null, counts);
    expect(screen.getByRole("link", { name: "Gerencia" })).toHaveAttribute("href", "/dashboard/gerencia");
    const sections = () => within(screen.getByRole("list", { name: "Secciones de gerencia" }));
    expect(sections().getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Pagos4", "/dashboard/gerencia/pagos"],
      ["Remesas", "/dashboard/gerencia/remesas"],
    ]);
    expect(sections().getByRole("link", { name: /Pagos/ })).toHaveAttribute("aria-current", "page");
    // Compras is closed meanwhile, its badge still there.
    expect(screen.queryByRole("list", { name: "Secciones de compras" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Compras/ })).toHaveTextContent("3 facturas vencidas o por vencer");
    unmount();
    // A remittance's own page keeps Remesas current.
    renderAt("/dashboard/gerencia/remesas/r-1", true, null, counts);
    expect(sections().getByRole("link", { name: "Remesas" })).toHaveAttribute("aria-current", "page");
    expect(sections().getByRole("link", { name: /Pagos/ })).not.toHaveAttribute("aria-current");
  });

  it("marks the Compras section open, on an invoice too", () => {
    renderAt("/dashboard/compras/facturas/inv-1", true, null, { requests: 0, orders: 1, invoices: 1, payments: 0, suppliers: 0, dueAttention: 0 });
    const sections = within(screen.getByRole("list", { name: "Secciones de compras" }));
    expect(sections.getByRole("link", { name: /Facturas/ })).toHaveAttribute("aria-current", "page");
    expect(sections.getByRole("link", { name: "Ofertas y pedidos" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Compras" })).toBeInTheDocument();
  });

  it("marks the one list current on a request for an offer's pages", () => {
    renderAt("/dashboard/compras/ofertas/q-1", true, null, { requests: 0, orders: 1, invoices: 0, payments: 0, suppliers: 0, dueAttention: 0 });
    const sections = within(screen.getByRole("list", { name: "Secciones de compras" }));
    expect(sections.getByRole("link", { name: "Ofertas y pedidos" })).toHaveAttribute("aria-current", "page");
    expect(sections.getByRole("link", { name: /Facturas/ })).not.toHaveAttribute("aria-current");
  });

  describe("Subcontratas", () => {
    const counts = { companies: 8, workers: 31, expiries: 5 };
    const sections = () => screen.queryByRole("list", { name: "Secciones de subcontratas" });

    it("is in the Red group for every staff member, collapsed elsewhere with its expiries", () => {
      renderAt("/dashboard/projects", false, counts);

      expect(screen.getByText("Red")).toBeInTheDocument();
      const link = screen.getByRole("link", { name: /Subcontratas/ });
      expect(link).toHaveAttribute("href", "/dashboard/subcontratas/empresas");
      expect(link).toHaveTextContent("5");
      expect(sections()).not.toBeInTheDocument();
    });

    it("opens its pages with their badges inside the section", () => {
      renderAt("/dashboard/subcontratas/trabajadores/w-1", true, counts);

      const links = within(sections()!).getAllByRole("link");
      expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
        ["Empresas8", "/dashboard/subcontratas/empresas"],
        ["Trabajadores31", "/dashboard/subcontratas/trabajadores"],
        ["Caducidades5 · 5 documentos caducados o por caducar", "/dashboard/subcontratas/empresas#caducidades"],
      ]);
      expect(within(sections()!).getByRole("link", { current: "page" })).toHaveTextContent("Trabajadores");
    });

    it("hides the expiries badge when nothing expires", () => {
      renderAt("/dashboard/subcontratas/empresas", true, { ...counts, expiries: 0 });
      expect(within(sections()!).getByRole("link", { name: "Caducidades" })).toBeInTheDocument();
    });
  });

  it("switches the portal's language from the settings menu", async () => {
    onLanguageChange.mockClear();
    renderAt("/dashboard/projects");
    // One menu at the foot of the rail (desktop), one in the top bar (phones).
    expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    const [settings] = screen.getAllByRole("button", { name: /Ajustes/ });
    fireEvent.click(settings!);

    const spanish = await screen.findByRole("menuitemradio", { name: "Español" });
    expect(spanish).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemradio", { name: "Inglés" })).toHaveAttribute("aria-checked", "false");

    fireEvent.click(spanish);
    expect(onLanguageChange).not.toHaveBeenCalled();
    fireEvent.click(settings!);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Inglés" }));
    await waitFor(() => expect(onLanguageChange).toHaveBeenCalledWith("en"));
  });

  it("offers what users deleted in the settings menu, to admins only", async () => {
    renderAt("/dashboard/projects");
    fireEvent.click(screen.getAllByRole("button", { name: /Ajustes/ })[0]!);
    expect(await screen.findByRole("menuitem", { name: "Elementos eliminados" })).toHaveAttribute("href", "/dashboard/eliminados");
    // Not a section of the rail.
    expect(within(screen.getByRole("navigation")).queryByText("Elementos eliminados")).not.toBeInTheDocument();
  });

  it("keeps what users deleted out of everyone else's settings menu", async () => {
    renderAt("/dashboard/projects", false);
    fireEvent.click(screen.getAllByRole("button", { name: /Ajustes/ })[0]!);
    expect(await screen.findByRole("menuitem", { name: "Cambiar contraseña" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Elementos eliminados" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Contacto para clientes" })).not.toBeInTheDocument();
  });

  it("offers the office the client's app shows in the settings menu, to admins", async () => {
    renderAt("/dashboard/projects");
    fireEvent.click(screen.getAllByRole("button", { name: /Ajustes/ })[0]!);
    expect(await screen.findByRole("menuitem", { name: "Contacto para clientes" })).toHaveAttribute("href", "/dashboard/contacto");
  });

  it.each([
    ["an admin", true],
    ["anyone else", false],
  ])("signs out from the settings menu, its last item, apart from the rest: %s", async (_who, isAdmin) => {
    onSignOut.mockClear();
    renderAt("/dashboard/projects", isAdmin);
    fireEvent.click(screen.getAllByRole("button", { name: /Ajustes/ })[0]!);

    const signOut = await screen.findByRole("menuitem", { name: "Cerrar sesión" });
    const items = screen.getAllByRole("menuitem");
    expect(items.at(-1)).toBe(signOut);
    // A rule of its own between it and the settings above.
    expect(signOut.previousElementSibling).toHaveAttribute("role", "separator");
    expect(onSignOut).not.toHaveBeenCalled();

    fireEvent.click(signOut);

    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
    expect(onSignOut).toHaveBeenCalledWith();
  });

  it("changes the user's password from the settings menu", async () => {
    onPasswordChange.mockClear();
    renderAt("/dashboard/projects");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const [settings] = screen.getAllByRole("button", { name: /Ajustes/ });
    fireEvent.click(settings!);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Cambiar contraseña" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Cambiar contraseña" }));
    fireEvent.change(dialog.getByLabelText("Contraseña actual"), { target: { value: "old-pass" } });
    fireEvent.change(dialog.getByLabelText("Nueva contraseña"), { target: { value: "CasaNordica26" } });
    fireEvent.change(dialog.getByLabelText("Repite la nueva contraseña"), { target: { value: "CasaNordica26" } });
    fireEvent.click(dialog.getByRole("button", { name: "Cambiar contraseña" }));

    await waitFor(() => expect(onPasswordChange).toHaveBeenCalledTimes(1));
    expect(Object.fromEntries(onPasswordChange.mock.calls[0]![0])).toEqual({
      currentPassword: "old-pass",
      newPassword: "CasaNordica26",
    });
    expect(await dialog.findByRole("status")).toHaveTextContent("Contraseña cambiada.");
  });
});
