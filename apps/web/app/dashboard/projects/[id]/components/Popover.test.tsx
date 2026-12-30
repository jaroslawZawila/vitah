// @vitest-environment jsdom
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Popover from "./Popover";

function Menu() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          Abrir
        </button>
        <Popover open={open} onClose={() => setOpen(false)} label="Panel">
          <input aria-label="Buscar" autoFocus />
        </Popover>
      </div>
      <button>Otra cosa</button>
    </>
  );
}

describe("Popover", () => {
  it("gives the focus back to its trigger on Escape, without moving the page", async () => {
    render(<Menu />);
    const trigger = screen.getByRole("button", { name: "Abrir" });
    await userEvent.click(trigger);
    expect(screen.getByRole("textbox", { name: "Buscar" })).toHaveFocus();
    const focus = vi.spyOn(trigger, "focus");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("leaves the focus with what is clicked outside", async () => {
    render(<Menu />);
    await userEvent.click(screen.getByRole("button", { name: "Abrir" }));
    await userEvent.click(screen.getByRole("button", { name: "Otra cosa" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Otra cosa" })).toHaveFocus();
  });
});
