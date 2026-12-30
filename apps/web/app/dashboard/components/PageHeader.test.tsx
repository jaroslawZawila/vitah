// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PageHeader from "./PageHeader";

describe("PageHeader", () => {
  it("leads with the way back, then what the record is, its name and status, one line and the actions", () => {
    render(
      <PageHeader back={<a href="/lista">Volver</a>} eyebrow="PED-049" title="Cubierta" status={<span>Contratado</span>} description="Maderas Pas" actions={<button>Editar</button>} />,
    );
    const header = screen.getByRole("banner");
    expect(header).toHaveTextContent("VolverPED-049CubiertaContratadoMaderas PasEditar");
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName("Cubierta");
    expect(header).not.toHaveClass("max-sm:contents");
  });

  it("lets a page's own tabs come straight after the title on a phone", () => {
    render(<PageHeader title="Obra" actions={<button>Editar</button>} tabsFollow />);
    expect(screen.getByRole("banner")).toHaveClass("max-sm:contents");
    expect(screen.getByRole("heading").parentElement!.parentElement).toHaveClass("max-sm:-order-1");
    expect(screen.getByRole("button").parentElement).not.toHaveClass("max-sm:-order-1");
  });
});
