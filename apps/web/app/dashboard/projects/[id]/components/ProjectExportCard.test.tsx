// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import type { ProjectExportInfo } from "@repo/core/contract";
import messages from "../../../../../messages/es.json";
import ProjectExportCard from "./ProjectExportCard";

const MB = 1024 * 1024;
const size = (...parts: number[]) => ({
  files: parts.length * 10,
  sizeBytes: parts.reduce((a, b) => a + b, 0),
  parts: parts.map((sizeBytes) => ({ files: 10, sizeBytes })),
});

const renderCard = (info: Partial<ProjectExportInfo> = {}) =>
  render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <ProjectExportCard projectId="p-1" info={{ size: size(120 * MB), withDeleted: null, last: null, ...info }} />
    </NextIntlClientProvider>,
  );
const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

describe("ProjectExportCard", () => {
  it("says what it holds and links to the ZIP", () => {
    renderCard();
    expect(screen.getByText(/^10 archivos · 120/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Descargar ZIP" })).toHaveAttribute("download");
    expect(hrefs()).toEqual(["/api/v1/projects/p-1/export?part=1"]);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("Nadie lo ha descargado todavía.")).toBeInTheDocument();
  });

  it("gives a big project in parts, each its link", () => {
    renderCard({ size: size(500 * MB, 90 * MB) });
    expect(screen.getByText(/Se descarga en 2 partes\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Parte 2 de 2 · 90/ })).toBeInTheDocument();
    expect(hrefs()).toEqual(["/api/v1/projects/p-1/export?part=1", "/api/v1/projects/p-1/export?part=2"]);
  });

  it("adds the deleted items only when ticked", async () => {
    renderCard({ withDeleted: size(500 * MB, 10 * MB) });
    const tick = screen.getByRole("checkbox", { name: "Incluir también los elementos eliminados" });
    expect(tick).not.toBeChecked();
    expect(hrefs()).toHaveLength(1);
    await userEvent.click(tick);
    expect(hrefs()).toEqual(["/api/v1/projects/p-1/export?part=1&deleted=1", "/api/v1/projects/p-1/export?part=2&deleted=1"]);
  });

  it("names who took it last", () => {
    renderCard({ last: { at: "2026-12-29T10:00:00Z", by: "Marta" } });
    expect(screen.getByText("Última descarga: 29 dic 2026, 11:00, por Marta.")).toBeInTheDocument();
  });
});
