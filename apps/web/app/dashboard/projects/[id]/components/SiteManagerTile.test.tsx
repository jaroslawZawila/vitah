// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../messages/es.json";
import SiteManagerTile from "./SiteManagerTile";

vi.mock("../../../../actions/contact", () => ({ setSiteManagerAction: vi.fn() }));
const actions = await import("../../../../actions/contact");

const javier = { id: "u-1", name: "Javier Ruiz", email: "javier@example.com", phone: "+34 600 111 222" };
const marta = { id: "u-2", name: null, email: "marta@example.com", phone: null };

function renderTile(siteManager: typeof javier | null = null) {
  return render(
    <NextIntlClientProvider locale="es" messages={messages}>
      <SiteManagerTile projectId="project-1" data={{ siteManager, options: [javier, marta] }} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(actions.setSiteManagerAction).mockReset().mockResolvedValue({ success: true });
});

const panel = async (opener: string) => {
  await userEvent.click(screen.getByRole("button", { name: opener }));
  return within(screen.getByRole("dialog", { name: opener }));
};
const sent = () => vi.mocked(actions.setSiteManagerAction).mock.calls;

describe("SiteManagerTile", () => {
  it("picks one of the staff, saying what the client will see", async () => {
    renderTile();
    const form = await panel("Elegir jefe de obra");
    const select = form.getByLabelText("Jefe de obra");
    expect(select).toHaveValue("");
    expect(form.getByRole("button", { name: "Guardar" })).toBeDisabled();

    await userEvent.selectOptions(select, "Javier Ruiz — javier@example.com");
    expect(form.getByText("El cliente verá su nombre, teléfono y email en la app.")).toBeInTheDocument();
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent()).toEqual([["project-1", "u-1"]]);
  });

  it("shows who it is and their phone, warns when the one picked has none, and can clear it", async () => {
    renderTile(javier);
    expect(screen.getByText("Javier Ruiz")).toBeInTheDocument();
    expect(screen.getByText("+34 600 111 222")).toBeInTheDocument();
    const form = await panel("Cambiar el jefe de obra");
    expect(form.getByLabelText("Jefe de obra")).toHaveValue("u-1");

    await userEvent.selectOptions(form.getByLabelText("Jefe de obra"), "marta@example.com");
    expect(form.getByText(/No tiene teléfono/)).toBeInTheDocument();

    await userEvent.selectOptions(form.getByLabelText("Jefe de obra"), "Sin jefe de obra");
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(sent()).toEqual([["project-1", null]]));
  });

  it("shows a refusal, and forgets it and the choice when closed", async () => {
    vi.mocked(actions.setSiteManagerAction).mockResolvedValue({ error: "user_not_found" });
    renderTile(javier);
    let form = await panel("Cambiar el jefe de obra");
    await userEvent.selectOptions(form.getByLabelText("Jefe de obra"), "marta@example.com");
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));
    expect(await form.findByRole("alert")).toHaveTextContent("Ese usuario ya no está activo. Elige otro.");

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    form = await panel("Cambiar el jefe de obra");
    expect(form.getByLabelText("Jefe de obra")).toHaveValue("u-1");
    expect(form.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("can't be closed while it saves, so a refusal is always seen", async () => {
    let answer!: (state: { error: "user_not_found" }) => void;
    vi.mocked(actions.setSiteManagerAction).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderTile(javier);
    const form = await panel("Cambiar el jefe de obra");
    await userEvent.selectOptions(form.getByLabelText("Jefe de obra"), "marta@example.com");
    await userEvent.click(form.getByRole("button", { name: "Guardar" }));
    expect(form.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(document.body);
    answer({ error: "user_not_found" });
    expect(await form.findByRole("alert")).toBeInTheDocument();
  });
});
