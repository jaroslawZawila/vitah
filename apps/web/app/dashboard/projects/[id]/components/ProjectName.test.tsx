// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { obraOptions } from "../../../../../test/obra-picker-fixture";
import ProjectName from "./ProjectName";

describe("ProjectName", () => {
  it("says which project this is in one line, with nothing to switch it", () => {
    const { container } = render(<ProjectName project={obraOptions[0]!} />);
    expect(container).toHaveTextContent(/^VTH-26-001 · Ana Peña Ruiz · Barrio Caviedes 12, Valdáliga$/);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("leaves out the client of a project without one", () => {
    const { container } = render(<ProjectName project={{ ...obraOptions[0]!, clientName: null }} />);
    expect(container).toHaveTextContent(/^VTH-26-001 · Barrio Caviedes 12, Valdáliga$/);
  });
});
