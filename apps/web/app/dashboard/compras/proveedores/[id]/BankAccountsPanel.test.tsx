// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupplierBankAccount } from "@repo/core/contract";
import messages from "../../../../../messages/es.json";
import BankAccountsPanel from "./BankAccountsPanel";

vi.mock("../../../../actions/remittances", () => ({ setBankAccountAction: vi.fn(), verifyBankAccountAction: vi.fn() }));
const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const actions = await import("../../../../actions/remittances");

const account: SupplierBankAccount = {
  id: "acc-1",
  iban: "ES9121000418450200051332",
  holder: "Montajes Steel Norte S.L.",
  createdBy: "Laura Pérez",
  createdAt: "2026-10-01T10:00:00.000Z",
  verifiedBy: null,
  verifiedAt: null,
  verificationNote: null,
  supersededAt: null,
};

const renderPanel = (props: Partial<Parameters<typeof BankAccountsPanel>[0]> = {}) =>
  render(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
      <BankAccountsPanel subcontractorId="sup-msn" accounts={[account]} canWrite {...props} />
    </NextIntlClientProvider>,
  );

beforeEach(() => vi.mocked(actions.setBankAccountAction).mockReset().mockResolvedValue({ success: true }));

describe("BankAccountsPanel", () => {
  it("opens the form to change the account on demand, and Cancelar closes it with nothing kept", async () => {
    renderPanel();
    expect(screen.getByText("Sin verificar")).toBeInTheDocument();
    expect(screen.queryByLabelText("Nuevo IBAN")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cambiar cuenta" }));
    await userEvent.type(screen.getByLabelText("Nuevo IBAN"), "ES00");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Nuevo IBAN")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cambiar cuenta" }));
    expect(screen.getByLabelText("Nuevo IBAN")).toHaveValue("");
    expect(actions.setBankAccountAction).not.toHaveBeenCalled();
  });

  it("adds a first account, and says why it couldn't", async () => {
    vi.mocked(actions.setBankAccountAction).mockResolvedValueOnce({ error: "invalid_iban" });
    renderPanel({ accounts: [] });
    await userEvent.click(screen.getByRole("button", { name: "Añadir cuenta" }));
    await userEvent.type(screen.getByLabelText("IBAN"), "ES9121000418450200051332");
    await userEvent.type(screen.getByLabelText("Titular de la cuenta"), "Montajes");
    await userEvent.click(screen.getByRole("button", { name: "Guardar cuenta" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar cuenta" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Guardar cuenta" }));
    expect(actions.setBankAccountAction).toHaveBeenLastCalledWith("sup-msn", { iban: "ES9121000418450200051332", holder: "Montajes" });
    await waitFor(() => expect(screen.queryByRole("form")).not.toBeInTheDocument());
  });

  it("offers viewers nothing to change", () => {
    renderPanel({ canWrite: false });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
