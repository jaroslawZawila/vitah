// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { SubcontractorDoc, SubcontractorDocVersion } from "@repo/core/contract";
import messages from "../../../../messages/es.json";
import DocumentList from "./DocumentList";

const doc = (requirementId: SubcontractorDoc["requirementId"]): SubcontractorDoc => ({
  id: `d-${requirementId}`,
  requirementId,
  workerId: null,
  projectId: null,
  status: null,
  state: "missing",
  daysLeft: null,
  issuedAt: null,
  expiresAt: null,
  notApplicableReason: null,
  requestedAt: null,
  current: null,
  versions: [],
  canOpen: true,
});

describe("DocumentList", () => {
  it("names each document and its legal basis, never its internal id", () => {
    const handler = vi.fn();
    const { container } = render(
      <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
        <DocumentList
          groups={[{ key: "mandatory", title: "Obligatorios", documents: [doc("rea_subcontrata"), doc("cert_aeat_contratistas")] }]}
          subcontractorId="c-1"
          kind="company"
          canManage
          onUpload={handler}
          onValidate={handler}
          onReject={handler}
          onNotApplicable={handler}
          onRequest={handler}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Certificado AEAT de contratistas")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/rea_subcontrata|cert_aeat_contratistas/);
  });

  it("names each figure in its cell for the phone's layout, where the table's headings are hidden", () => {
    const handler = vi.fn();
    const current = {
      id: "v-1",
      version: 2,
      filename: "rea.pdf",
      sizeBytes: 1000,
      issuedAt: "2026-01-10",
      expiresAt: "2029-01-10",
      uploadedBy: "Ana",
      uploadedAt: "2026-01-11T09:00:00.000Z",
      outcome: "validated" as const,
      reviewedBy: "Luis",
      reviewedAt: "2026-01-12T09:00:00.000Z",
      rejectReason: null,
    };
    render(
      <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
        <DocumentList
          groups={[
            {
              key: "mandatory",
              title: "Obligatorios",
              documents: [{ ...doc("rea_subcontrata"), state: "validated", issuedAt: "2026-01-10", expiresAt: "2029-01-10", current, versions: [current] }],
            },
          ]}
          subcontractorId="c-1"
          kind="company"
          canManage
          onUpload={handler}
          onValidate={handler}
          onReject={handler}
          onNotApplicable={handler}
          onRequest={handler}
        />
      </NextIntlClientProvider>,
    );
    const cells = screen.getAllByRole("cell");
    for (const [label, text] of [
      ["Emitido", "10 ene 2026"],
      ["Caduca", "10 ene 2029"],
      ["Versión", "v2"],
      ["Validado por", "Luis"],
    ]) {
      const cell = cells.find((c) => c.textContent?.startsWith(label!));
      expect(cell?.textContent).toContain(text);
    }
  });

  it("links a health document's versions only for those who may open it, and says why not otherwise", () => {
    const handler = vi.fn();
    const version = (id: string, n: number): SubcontractorDocVersion => ({
      id,
      version: n,
      filename: "apto.pdf",
      sizeBytes: 1000,
      issuedAt: "2026-01-10",
      expiresAt: "2027-01-10",
      uploadedBy: "Ana",
      uploadedAt: "2026-01-11T09:00:00.000Z",
      outcome: "validated",
      reviewedBy: "Luis",
      reviewedAt: "2026-01-12T09:00:00.000Z",
      rejectReason: null,
    });
    const versions = [version("v-2", 2), version("v-1", 1)];
    const medical = (canOpen: boolean): SubcontractorDoc => ({
      ...doc("aptitud_medica"),
      workerId: "w-1",
      status: "validated",
      state: "validated",
      current: versions[0]!,
      versions,
      canOpen,
    });
    const list = (canOpen: boolean) => (
      <NextIntlClientProvider locale="es" messages={messages} timeZone="UTC">
        <DocumentList
          groups={[{ key: "health", title: "Salud", documents: [medical(canOpen)] }]}
          subcontractorId="c-1"
          kind="company"
          canManage={false}
          onUpload={handler}
          onValidate={handler}
          onReject={handler}
          onNotApplicable={handler}
          onRequest={handler}
        />
      </NextIntlClientProvider>
    );

    const { container, rerender } = render(list(false));
    fireEvent.click(screen.getByRole("button", { name: /v2/ }));
    expect(container.querySelector('a[href*="/versions/"]')).toBeNull();
    expect(screen.getByText("Datos de salud: solo administradores y gestores")).toBeInTheDocument();
    expect(screen.getByText(/v1 subida el/)).toBeInTheDocument();

    rerender(list(true));
    expect(screen.getByRole("link", { name: "Ver" })).toHaveAttribute("href", "/api/v1/subcontractors/c-1/versions/v-2");
    expect(screen.getByRole("link", { name: /v1 subida el/ })).toHaveAttribute("href", "/api/v1/subcontractors/c-1/versions/v-1");
    expect(screen.queryByText("Datos de salud: solo administradores y gestores")).toBeNull();
  });
});
