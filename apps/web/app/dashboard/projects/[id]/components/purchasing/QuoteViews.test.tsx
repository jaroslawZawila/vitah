// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../../../../messages/es.json";
import { OfferWarningsPill } from "./DocumentCheckViews";
import { missingKinds, NewQuoteForm, OfferCard } from "./QuoteViews";

const suppliers = [
  {
    id: "s-1",
    name: "Perfiles Norte S.L.",
    code: "PRV025",
    suppliesOnly: false,
  },
];

const chapters = [
  { code: "02", name: "Cimentación y protección frente al radón — DB-HS 6", subjectCode: "CIM" },
  { code: "03", name: "Estructura Steel Frame e ingeniería BIM", subjectCode: "EST" },
];

const wrap = (children: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={messages} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

describe("missingKinds", () => {
  it("names what a request lacks: a PDF, an e-mail (.eml or .msg)", () => {
    expect(missingKinds([new File(["x"], "a.PDF"), new File(["x"], "b.msg")])).toEqual([]);
    expect(missingKinds([new File(["x"], "a.eml")])).toEqual(["pdf"]);
    expect(missingKinds([])).toEqual(["pdf", "email"]);
  });
});

describe("NewQuoteForm", () => {
  it("asks before saving without a PDF or an e-mail, and saves anyway only when told", async () => {
    const onSubmit = vi.fn();
    render(
      wrap(
        <NewQuoteForm
          suppliers={suppliers}
          chapters={chapters}
          today="2026-11-28"
          pending={false}
          onSubmit={onSubmit}
          cancelHref="/dashboard/compras"
        />,
      ),
    );
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/dashboard/compras");
    // Neither the subject's code nor the kind is asked: the chapter and the supplier give them.
    expect(screen.queryByLabelText("Código del asunto")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Tipo")).not.toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByLabelText("Capítulo del presupuesto"),
      "03 · Estructura Steel Frame e ingeniería BIM (EST)",
    );
    await userEvent.type(screen.getByLabelText("Asunto o suministro"), "Estructura LSF");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog", { name: "Falta un documento" })).toHaveTextContent("un PDF · un correo");
    await userEvent.click(screen.getByRole("button", { name: "Volver y adjuntar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar igualmente" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        chapterCode: "03",
        subject: "Estructura LSF",
        subcontractorId: "s-1",
      }),
      true,
    );
  });
});

describe("NewQuoteForm on another obra", () => {
  it("asks for the chapter again when the obra now picked does not have the one chosen", async () => {
    const withOption = [...chapters, { code: "OP1", name: "Piscina", subjectCode: "OP1" }];
    const form = (list: typeof chapters) =>
      wrap(<NewQuoteForm suppliers={suppliers} chapters={list} today="2026-11-28" pending={false} onSubmit={() => {}} cancelHref="/dashboard/compras" />);
    const { rerender } = render(form(withOption));
    const chapter = () => screen.getByLabelText<HTMLSelectElement>("Capítulo del presupuesto");
    await userEvent.selectOptions(chapter(), "OP1 · Piscina (OP1)");
    expect(chapter().value).toBe("OP1");
    rerender(form(chapters));
    expect(chapter().value).toBe("");
  });
});

describe("OfferCard", () => {
  it("shows the code, the supplier, the amount without VAT and the lines; actions come from the container", () => {
    render(
      wrap(
        <OfferCard
          offer={{
            id: "o-1",
            quoteId: "q-1",
            projectId: "p-1",
            code: "EST-PRV025-003",
            sequence: 3,
            receivedOn: "2026-11-10",
            status: "received",
            amountCents: 7_600_000,
            notes: null,
            supplierName: "Perfiles Norte S.L.",
            subject: "Estructura LSF",
            subjectCode: "EST",
            kind: "subcontract",
            approvedBy: null,
            approvedAt: null,
            order: null,
            lines: [
              {
                lineageId: "l-1",
                chapterCode: "04",
                code: "04.01",
                description: "Estructura",
                costCents: 8_000_000,
                amountCents: 7_600_000,
              },
            ],
            warnings: 0,
          }}
          actions={<button type="button">Aprobar oferta</button>}
        />,
      ),
    );
    expect(screen.getByText("EST-PRV025-003")).toBeInTheDocument();
    expect(screen.getByText("Pendiente de selección")).toBeInTheDocument();
    expect(screen.getAllByText("76.000,00 €").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Aprobar oferta" })).toBeInTheDocument();
    expect(screen.queryByText(/avisos?$/)).not.toBeInTheDocument();
  });
});

describe("OfferWarningsPill", () => {
  it("shows an offer's open AI warnings, linking to them on its request; none, nothing", () => {
    const { rerender } = render(wrap(<OfferWarningsPill offer={{ quoteId: "q-1", warnings: 2 }} />));
    expect(screen.getByRole("link", { name: /2 avisos/ })).toHaveAttribute("href", "/dashboard/compras/ofertas/q-1#revision-ia");
    rerender(wrap(<OfferWarningsPill offer={{ quoteId: "q-1", warnings: 0 }} />));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
