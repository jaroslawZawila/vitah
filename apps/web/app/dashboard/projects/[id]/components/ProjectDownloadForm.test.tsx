// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectExportInfo } from "@repo/core/contract";
import messages from "../../../../../messages/es.json";
import ProjectDownloadForm from "./ProjectDownloadForm";

const MB = 1024 * 1024;
const size = (...parts: number[]) => ({
  files: parts.length * 10,
  sizeBytes: parts.reduce((a, b) => a + b, 0),
  parts: parts.map((sizeBytes) => ({ files: 10, sizeBytes })),
});

const onClose = vi.fn();
beforeEach(() => onClose.mockReset());
// jsdom has nowhere to download to.
beforeEach(() => {
  const stay = (event: Event) => event.preventDefault();
  document.addEventListener("click", stay);
  return () => document.removeEventListener("click", stay);
});

const renderForm = (info: Partial<ProjectExportInfo> = {}) =>
  render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <ProjectDownloadForm projectId="p-1" onClose={onClose} info={{ name: "VTH-26-001_2026-12-30", size: size(120 * MB), withDeleted: null, last: null, ...info }} />
    </NextIntlClientProvider>,
  );
const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

const NAMED = "name=VTH-26-001_2026-12-30";

describe("ProjectDownloadForm", () => {
  it("says what it holds and links to the ZIP, closing as it downloads", async () => {
    renderForm();
    expect(screen.getByText(/^120/)).toBeInTheDocument();
    expect(screen.getByText("10 archivos y datos en Excel")).toBeInTheDocument();
    expect(screen.getByText("Nadie todavía")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Descargar" });
    expect(link).toHaveAttribute("download");
    expect(hrefs()).toEqual([`/api/v1/projects/p-1/export?part=1&${NAMED}`]);
    await userEvent.click(link);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("takes another name for the file; blank, the project's own", async () => {
    renderForm();
    const name = screen.getByRole("textbox", { name: "Nombre del archivo" });
    expect(name).toHaveValue("VTH-26-001_2026-12-30");
    await userEvent.clear(name);
    expect(hrefs()).toEqual(["/api/v1/projects/p-1/export?part=1"]);
    await userEvent.type(name, "Casa Muñoz & hijos ");
    expect(new URL(hrefs()[0]!, "https://x.test").searchParams.get("name")).toBe("Casa Muñoz & hijos");
  });

  it("gives a big project in parts, each its link, and stays for the next", async () => {
    renderForm({ size: size(500 * MB, 90 * MB) });
    expect(screen.getByText(/Se descarga en 2 partes/)).toBeInTheDocument();
    expect(hrefs()).toEqual([`/api/v1/projects/p-1/export?part=1&${NAMED}`, `/api/v1/projects/p-1/export?part=2&${NAMED}`]);
    await userEvent.click(screen.getByRole("link", { name: /^Parte 2 de 2 · 90/ }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("adds the deleted items only when ticked", async () => {
    renderForm({ withDeleted: size(500 * MB, 10 * MB) });
    const tick = screen.getByRole("checkbox", { name: "Incluir los elementos eliminados" });
    expect(tick).not.toBeChecked();
    expect(hrefs()).toHaveLength(1);
    await userEvent.click(tick);
    expect(screen.getByText("20 archivos y datos en Excel")).toBeInTheDocument();
    expect(hrefs()).toEqual([
      `/api/v1/projects/p-1/export?part=1&deleted=1&${NAMED}`,
      `/api/v1/projects/p-1/export?part=2&deleted=1&${NAMED}`,
    ]);
  });

  it("names who took it last, if they are still known", () => {
    const { unmount } = renderForm({ last: { at: "2026-12-29T10:00:00Z", by: "Marta" } });
    expect(screen.getByText("29 dic 2026, 11:00 · Marta")).toBeInTheDocument();
    unmount();
    renderForm({ last: { at: "2026-12-29T10:00:00Z", by: null } });
    expect(screen.getByText("29 dic 2026, 11:00")).toBeInTheDocument();
  });
});
