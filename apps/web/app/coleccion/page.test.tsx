// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../messages/es.json";
import { firstLoadBytes } from "./home-build";
import { HOMES } from "./homes";
import CollectionPage from "./page";

beforeEach(() => vi.stubEnv("COLLECTION_ASSETS_URL", "https://abc123.public.blob.vercel-storage.com/coleccion"));
afterEach(() => vi.unstubAllEnvs());

function renderPage() {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
      <CollectionPage />
    </NextIntlClientProvider>,
  );
}

describe("the collection page", () => {
  it("lists each home, its tour opening as a page of its own", () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "Colección" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(HOMES.length);
    const link = screen.getByRole("link", { name: "Vivienda unifamiliar de dos plantas" });
    expect(link).toHaveAttribute("href", "/coleccion/vivienda-unifamiliar");
    expect(screen.getByText("4 dormitorios · 2 baños · 4 colecciones de acabados")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver al acceso" })).toHaveAttribute("href", "/");
  });

  it("says how much the tour downloads before it starts", () => {
    renderPage();

    const mb = (firstLoadBytes(HOMES[0]!.build) / 1024 / 1024).toFixed(1).replace(".", ",");
    expect(screen.getByText(`Descarga de unos ${mb} MB`)).toBeInTheDocument();
  });

  it("is not found while the tours' files have nowhere to come from", () => {
    vi.stubEnv("COLLECTION_ASSETS_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(renderPage).toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});
