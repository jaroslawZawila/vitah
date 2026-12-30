// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../messages/es.json";
import BackLink, { NavigationTracker, resetVisited } from "./BackLink";

const navigation = { pathname: "/dashboard/compras", search: "" };
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

const ORDER = "/dashboard/projects/p-1/compras/o-1";
const PARENT = "/dashboard/projects/p-1/compras";

function Page({ href }: { href: string }) {
  return (
    <NextIntlClientProvider locale="es" messages={messages}>
      <NavigationTracker />
      <BackLink href={href} />
    </NextIntlClientProvider>
  );
}

const goTo = (url: string) => {
  const [pathname, search = ""] = url.split("?");
  navigation.pathname = pathname!;
  navigation.search = search;
};

/** Visits each address in turn, as the app router would, and gives the last one's way back. */
function visit(urls: string[], href = PARENT) {
  goTo(urls[0]!);
  const view = render(<Page href={href} />);
  for (const url of urls.slice(1)) {
    act(() => goTo(url));
    view.rerender(<Page href={href} />);
  }
  return screen.getByRole("link");
}

describe("BackLink", () => {
  const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
  beforeEach(() => resetVisited());
  afterEach(() => back.mockClear());

  it("names the page it was opened from and goes back to it", () => {
    const link = visit(["/dashboard/compras", ORDER]);

    expect(link).toHaveAccessibleName("← Volver a Ofertas y pedidos");
    expect(link).toHaveAttribute("href", "/dashboard/compras");
    expect(link).toHaveAttribute("data-back-link"); // hides the project layout's "Volver a Proyectos"
    expect(fireEvent.click(link)).toBe(false); // the browser's own back, which restores the scroll
    expect(back).toHaveBeenCalledOnce();
  });

  it("keeps the filters of the list it was opened from", () => {
    const link = visit(["/dashboard/compras", "/dashboard/compras?etapa=pedido&page=2", ORDER]);
    expect(link).toHaveAttribute("href", "/dashboard/compras?etapa=pedido&page=2");
  });

  it("names a record by what it is", () => {
    expect(visit(["/dashboard/compras/proveedores/s-1", ORDER])).toHaveAccessibleName("← Volver al proveedor");
  });

  it("names its parent when opened straight from a URL, and follows the link", () => {
    const link = visit([ORDER]);
    expect(link).toHaveAccessibleName("← Volver a Compras");
    expect(link).toHaveAttribute("href", PARENT);
    expect(fireEvent.click(link)).toBe(true);
    expect(back).not.toHaveBeenCalled();
  });

  it("passes over a form: back from an order just saved is its list", () => {
    const link = visit(["/dashboard/compras", ORDER, `${ORDER}/editar`, ORDER]);
    expect(link).toHaveAccessibleName("← Volver a Ofertas y pedidos");
    // The browser's back would be the form, so the link is followed.
    expect(fireEvent.click(link)).toBe(true);
    expect(back).not.toHaveBeenCalled();

    resetVisited();
    document.body.innerHTML = "";
    expect(visit([PARENT, `${PARENT}/nuevo`, ORDER])).toHaveAttribute("href", PARENT);
  });

  it("goes back to the page itself from one of its views", () => {
    const link = visit(["/dashboard/projects/p-1/obra", PARENT, `${PARENT}?vista=ofertas`], `${PARENT}?etapa=oferta`);
    expect(link).toHaveAccessibleName("← Volver a Compras");
    expect(link).toHaveAttribute("href", `${PARENT}?etapa=oferta`);
  });

  it("leaves ⌘-click to the browser", () => {
    expect(fireEvent.click(visit(["/dashboard/compras", ORDER]), { metaKey: true })).toBe(true);
    expect(back).not.toHaveBeenCalled();
  });
});
