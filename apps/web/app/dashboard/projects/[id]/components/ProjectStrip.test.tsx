// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/es.json";
import { obraOptions } from "../../../../../test/obra-picker-fixture";
import ProjectStrip from "./ProjectStrip";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const options = obraOptions.map((o) => ({ ...o, stage: 6 as const }));

const renderAt = (pathname: string, search = "", projectId = "p-1") => {
  window.history.replaceState(null, "", search ? `${pathname}?${search}` : pathname);
  return render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <ProjectStrip projectId={projectId} options={options} />
    </NextIntlClientProvider>,
  );
};

beforeEach(() => router.push.mockReset());

describe("ProjectStrip", () => {
  it("says which project this is: its code, client, address and stage", () => {
    renderAt("/dashboard/projects/p-1");
    // The phone's one line (its stage by number), and the bar from `sm`.
    expect(screen.getAllByText("VTH-26-001")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Ana Peña Ruiz.*Etapa 6.*Cambiar de obra/ })).toBeInTheDocument();
    expect(screen.getByText("Etapa 6 · Ejecución de obra")).toBeInTheDocument();
    expect(screen.getByText("Barrio Caviedes 12, Valdáliga")).toBeInTheDocument();
  });

  it("opens another project on the same tab", async () => {
    renderAt("/dashboard/projects/p-1/obra/costes");
    await userEvent.type(screen.getByRole("combobox"), "comillas");
    await userEvent.click(within(screen.getByRole("listbox")).getByRole("option"));
    expect(router.push).toHaveBeenCalledWith("/dashboard/projects/p-2/obra/costes");
  });

  it("keeps the offers to approve", async () => {
    renderAt("/dashboard/projects/p-1/compras", "vista=ofertas");
    await userEvent.type(screen.getByRole("combobox"), "suances");
    await userEvent.keyboard("{Enter}");
    expect(router.push).toHaveBeenCalledWith("/dashboard/projects/p-3/compras?vista=ofertas");
  });

  it("leaves a project that isn't there to its page", () => {
    const { container } = renderAt("/dashboard/projects/gone", "", "gone");
    expect(container).toBeEmptyDOMElement();
  });
});
