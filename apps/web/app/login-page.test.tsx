// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../messages/es.json";
import LoginPage from "./page";

vi.mock("./components/LoginForm", () => ({ LoginForm: () => null }));

afterEach(() => vi.unstubAllEnvs());

function renderPage() {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
      <LoginPage />
    </NextIntlClientProvider>,
  );
}

describe("the login page's link to the collection", () => {
  it("shows once the tours have somewhere to load from", () => {
    vi.stubEnv("COLLECTION_ASSETS_URL", "https://abc123.public.blob.vercel-storage.com/coleccion");
    renderPage();

    expect(screen.getByRole("link", { name: "Ver la colección de viviendas" })).toHaveAttribute("href", "/coleccion");
  });

  it("is hidden until then", () => {
    vi.stubEnv("COLLECTION_ASSETS_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    renderPage();

    expect(screen.queryByRole("link", { name: "Ver la colección de viviendas" })).toBeNull();
  });
});

describe("the login page's legal links", () => {
  it("links to the legal notice and the privacy policy set for the deployment", () => {
    vi.stubEnv("LEGAL_NOTICE_URL", "https://vitah.es/aviso-legal");
    vi.stubEnv("PRIVACY_POLICY_URL", "https://vitah.es/privacidad");
    renderPage();

    expect(screen.getByRole("link", { name: "Aviso legal" })).toHaveAttribute("href", "https://vitah.es/aviso-legal");
    expect(screen.getByRole("link", { name: "Privacidad" })).toHaveAttribute("href", "https://vitah.es/privacidad");
  });

  it("shows none while they aren't set", () => {
    vi.stubEnv("LEGAL_NOTICE_URL", "");
    vi.stubEnv("PRIVACY_POLICY_URL", "");
    renderPage();

    expect(screen.queryByRole("navigation", { name: "Información legal" })).toBeNull();
  });
});
