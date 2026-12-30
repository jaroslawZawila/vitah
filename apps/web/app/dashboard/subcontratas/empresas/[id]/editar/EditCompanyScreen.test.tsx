// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../messages/es.json";
import { EMPTY_COMPANY_DRAFT } from "../../../components/fields/draft";
import EditCompanyScreen from "./EditCompanyScreen";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/dashboard/subcontratas/empresas/c-1/editar",
}));
vi.mock("../../../../../actions/subcontractors", () => ({ updateSubcontractorAction: vi.fn() }));
const { updateSubcontractorAction } = await import("../../../../../actions/subcontractors");

const initial = {
  ...EMPTY_COMPANY_DRAFT,
  legalName: "Electricidad Saja S.L.",
  taxId: "B39654322",
  address: "C/ Mayor 1",
  postalCode: "39570",
  city: "Potes",
};
const companyPage = "/dashboard/subcontratas/empresas/c-1";

function renderScreen() {
  return render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
      <EditCompanyScreen id="c-1" initial={initial} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  router.push.mockReset();
  vi.mocked(updateSubcontractorAction).mockReset().mockResolvedValue({ success: true });
});

describe("EditCompanyScreen", () => {
  it("says which company it edits, with its page as the way back and Cancelar", () => {
    renderScreen();
    expect(screen.getByRole("form", { name: "Editar datos" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Editar datos" })).toBeInTheDocument();
    expect(screen.getByText("Electricidad Saja S.L.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Volver a la empresa" })).toHaveAttribute("href", companyPage);
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", companyPage);
  });

  it("saves and goes back to the company", async () => {
    renderScreen();
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(companyPage));
    expect(updateSubcontractorAction).toHaveBeenCalledWith("c-1", expect.objectContaining({ legalName: "Electricidad Saja S.L." }));
  });

  it("stays on the form when the server refuses", async () => {
    vi.mocked(updateSubcontractorAction).mockResolvedValue({ error: "tax_id_exists" });
    renderScreen();
    await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ya hay una empresa con ese CIF/NIF.");
    expect(router.push).not.toHaveBeenCalled();
  });
});
