import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiUsage, budgetGenerations, db, eq } from "@repo/db";
import { createTestDocument, createTestProject, createTestTenant, createTestUser, resetDatabase } from "@repo/db/testing";
import { budgetGenerationsService as svc, budgetService, type Ctx } from "../src";
import * as claude from "../src/budget-ai/claude";
import { copyPart, placedRows, readLines, statedTotal, toCopyDraftLines, type CopiedLine } from "../src/budget-ai/copy";
import { framerChapter } from "../src/budget-ai/postprocess";
import { amountOf, parseBc3, parseBc3Budget, parseXlsxBudget } from "../src/budget-ai/measurements";
import { extractProject, generateGroup, prepareInputs, saveDraft } from "../src/budget-ai/pipeline";
import type { CopiedLines, ProjectExtraction } from "../src/budget-ai/schemas";
import { computeChecks } from "../src/budget-review";
import { DEFAULT_MARGINS, type BudgetChapter } from "../src/contract";
import { unitPrice } from "../src/obra-calc";
import { files } from "../src/testing";

// ─── CV-06: copying an existing budget into Rev.0 ────────────────────────────

vi.mock("../src/storage", () => import("../src/testing"));
vi.mock("../src/budget-ai/claude", async (importActual) => ({
  ...(await importActual<typeof import("../src/budget-ai/claude")>()),
  uploadFile: vi.fn(async (name: string) => `file_${name}`),
  structuredCall: vi.fn(),
}));

const EXTRACTION: ProjectExtraction = {
  datos: { cliente: "D. Roberto Guzmán Mesa", ubicacion: "C/ de la Arboleda 3", municipio: "Zarzalejo", provincia: "Madrid", refCatastral: "", arquitecto: "", tipologia: "Unifamiliar aislada", plantas: 2, m2c: 184.91, m2u: 139.7, parcela: 0 },
  superficies: { planta: [], fachada: 0, huecos: 0, cubierta: 0, perimetro: 0, forjados: 0, terrazas: 0 },
  recuento: { ventanas: 0, puertasExt: 0, puertasInt: 0, banos: 2, aseos: 0, dormitorios: 3 },
  sistema: "Steel Frame",
  mediciones: [],
  incoherencias: [],
  supuestos: [{ titulo: "Parcela", texto: "Sin superficie" }],
  portada: { programa: "", base: "", alcance: "", sistemaConstructivo: "" },
  justificacion: { intro: "", apartados: [] },
  criterioMedicion: "Las del presupuesto existente",
  notasCapitulo: [],
  noIncluido: [],
};

/**
 * A priced BC3: three chapters, a line priced by its decomposition (0,1 h × 20 € + 0,05 h × 40 € = 4 €),
 * one measured, one with a long text, one the document's own contingency and one without a price.
 * The root's price is the document's total: 41,32 + 300 + 1.000 + 500 = 1.841,32 €.
 */
const BC3 = [
  "~V|SOFT|FIEBDC-3/2016|ANSI|",
  "~C|OBRA##||Vivienda Arboleda|1841.32|",
  "~C|01#||Movimiento de tierras|0|",
  "~C|01.01|m3|Excavación en zanjas|13.33|",
  "~T|01.01|Excavación en zanjas de cimentación, con medios mecánicos.|",
  "~C|01.02|m3|Transporte a vertedero|0|",
  "~C|MO01|h|Peón|20|",
  "~C|MQ01|h|Camión|40|",
  "~D|01.02|MO01\\1\\0.1\\MQ01\\1\\0.05\\|",
  "~C|02#||Cimentación|0|",
  "~C|02.01|m3|Hormigón HA-25|100|",
  "~C|03#||Varios|0|",
  "~C|03.01|ud|Imprevistos de la obra|500|",
  "~C|03.02|ud|Remates sin precio||",
  "~D|OBRA##|01#\\1\\1\\02#\\1\\1\\03#\\1\\1\\|",
  "~D|01#|01.01\\1\\3.06\\01.02\\1\\75\\|",
  "~M|01#\\01.01|1|3.10|",
  "~D|02#|02.01\\1\\10\\|",
  "~D|03#|03.01\\1\\1\\03.02\\1\\2\\|",
].join("\r\n");

const SOURCE_CHAPTERS: Record<string, string> = { "Movimiento de tierras": "01", Cimentación: "02", Varios: "16" };

/** Claude, faked: the project's data; each read line placed by its document chapter (contingency in none); `copy` for a PDF. */
function fakeClaude(copy: (index: number) => CopiedLines = () => ({ partidas: [], total: 0 })) {
  vi.mocked(claude.structuredCall).mockImplementation(async (options, context) => {
    await db.insert(aiUsage).values({ tenantId: context.tenantId, purpose: context.purpose, model: options.model, inputTokens: 1000, outputTokens: 100, costMicroUsd: 6_000 });
    if (context.purpose === "budget.extract") return EXTRACTION as never;
    const index = Number(context.purpose.split(".").pop());
    if (context.purpose.startsWith("budget.copy.")) return copy(index) as never;
    const text = options.content.map((b) => ("text" in b ? b.text : "")).join("\n");
    const partidas = [...text.matchAll(/^(\d+) \| (.*?) \| (.*?) \| (.*?) \| (.*)$/gm)].map(([, n, chapter, , , description]) => ({
      n: Number(n),
      cap: /imprevistos/i.test(description!) ? "" : SOURCE_CHAPTERS[chapter!] ?? "",
    }));
    return { partidas } as never;
  });
}

async function setup(existing: { filename: string; content: BlobPart; contentType: string }) {
  const tenant = await createTestTenant();
  const user = await createTestUser(tenant.id, { role: "manager" });
  const project = await createTestProject(tenant.id);
  const ctx: Ctx = { tenantId: tenant.id, userId: user.id, role: "manager" };
  const plans = await createTestDocument(tenant.id, project.id, { title: "Planos", category: "budget", budgetInput: "plans", visibleToClient: false });
  files.set(plans.pathname, new Blob(["%PDF-1.7 planos"]));
  const budget = await createTestDocument(tenant.id, project.id, {
    title: "Presupuesto Arboleda",
    category: "budget",
    budgetInput: "existing",
    visibleToClient: false,
    filename: existing.filename,
    contentType: existing.contentType,
    pathname: `tenants/${tenant.id}/projects/${project.id}/inputs/${existing.filename}`,
  });
  files.set(budget.pathname, new Blob([existing.content]));
  return { tenant, project, ctx, documentIds: [plans.id, budget.id] };
}

const bc3Setup = () => setup({ filename: "presupuesto.bc3", content: BC3, contentType: "application/octet-stream" });

async function run(generationId: string) {
  await prepareInputs(generationId);
  await extractProject(generationId);
  for (const index of [0, 1, 2, 3]) await generateGroup(generationId, index);
  return saveDraft(generationId);
}

beforeEach(async () => {
  await resetDatabase();
  files.clear();
  vi.mocked(claude.structuredCall).mockReset();
  vi.mocked(claude.uploadFile).mockClear();
});

describe("reading an existing budget's prices", () => {
  it("BC3: each line's price, its own or its decomposition's, its long text and the root's total", () => {
    const { rows, total } = parseBc3Budget(new TextEncoder().encode(BC3));

    expect(total).toBe(1841.32);
    expect(rows.map((r) => [r.chapter, r.code, r.description, r.unit, r.quantity, r.unitPrice])).toEqual([
      ["Movimiento de tierras", "01.01", "Excavación en zanjas de cimentación, con medios mecánicos.", "m3", 3.1, 13.33],
      ["Movimiento de tierras", "01.02", "Transporte a vertedero", "m3", 75, 4],
      ["Cimentación", "02.01", "Hormigón HA-25", "m3", 10, 100],
      ["Varios", "03.01", "Imprevistos de la obra", "ud", 1, 500],
      ["Varios", "03.02", "Remates sin precio", "ud", 2, null],
    ]);
    // The measurements' reading of the same file is unchanged: summaries, no prices.
    expect(parseBc3(new TextEncoder().encode(BC3))[0]).toEqual({ chapter: "Movimiento de tierras", code: "01.01", description: "Excavación en zanjas", unit: "m3", quantity: 3.1 });
  });

  it("writes Spanish numbers as numbers", () => {
    expect([amountOf("1.234,56 €"), amountOf("1234,5"), amountOf("1,234.56"), amountOf("1.234"), amountOf("12.5"), amountOf(7), amountOf({ result: 3 })]).toEqual([
      1234.56, 1234.5, 1234.56, 1234, 12.5, 7, 3,
    ]);
    expect([amountOf(""), amountOf("m2"), amountOf(null), amountOf("1-2")]).toEqual([null, null, null, null]);
  });

  async function workbook(rows: unknown[][], name = "Presupuesto") {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet(name);
    for (const row of rows) sheet.addRow(row);
    return new Uint8Array(await book.xlsx.writeBuffer());
  }

  it("Excel: finds the columns by their headings and reads chapters, lines, continued descriptions and totals", async () => {
    const bytes = await workbook([
      ["PRESUPUESTO 041/2026"],
      [],
      ["Código", "Ud", "Descripción", "Medición", "Precio", "Importe"],
      ["01", "", "MOVIMIENTO DE TIERRAS", "", "", 4132.3],
      ["01.01", "m3", "Excavación en zanjas", 3.1, "13,33", 41.32],
      ["", "", "con medios mecánicos", "", "", ""],
      ["01.02", "m3", "Transporte a vertedero", "75", "", 300],
      ["", "", "Total capítulo 01", "", "", 341.32],
      ["02", "", "CIMENTACIÓN", "", "", ""],
      ["02.01", "m3", "Hormigón HA-25", 10, { formula: "B1", result: 100 }, 1000],
      ["", "", "TOTAL PRESUPUESTO", "", "", 1341.32],
    ]);

    const budget = await parseXlsxBudget(bytes);

    expect(budget!.total).toBe(1341.32);
    expect(budget!.rows).toEqual([
      { chapter: "MOVIMIENTO DE TIERRAS", code: "01.01", description: "Excavación en zanjas\ncon medios mecánicos", unit: "m3", quantity: 3.1, unitPrice: 13.33 },
      // No price: its amount ÷ its quantity.
      { chapter: "MOVIMIENTO DE TIERRAS", code: "01.02", description: "Transporte a vertedero", unit: "m3", quantity: 75, unitPrice: 4 },
      { chapter: "CIMENTACIÓN", code: "02.01", description: "Hormigón HA-25", unit: "m3", quantity: 10, unitPrice: 100 },
    ]);
  });

  it("Excel: a title right after a line starts a chapter; a sheet repeating the budget is read once", async () => {
    const book = new ExcelJS.Workbook();
    for (const name of ["Presupuesto", "Copia"]) {
      const sheet = book.addWorksheet(name);
      sheet.addRow(["Descripción", "Cantidad", "Precio"]);
      sheet.addRow(["Excavación", 2, 10]);
      sheet.addRow(["CAPÍTULO 02 ESTRUCTURA"]);
      sheet.addRow(["Perfil C150", 3, 20]);
    }
    const budget = await parseXlsxBudget(new Uint8Array(await book.xlsx.writeBuffer()));

    expect(budget!.rows.map((r) => [r.chapter, r.description])).toEqual([
      ["Presupuesto", "Excavación"],
      ["CAPÍTULO 02 ESTRUCTURA", "Perfil C150"],
    ]);
    expect(budget!.total).toBe(80);
  });

  it("Excel: null when no sheet's headings name a description, a quantity and a price (the AI reads it then)", async () => {
    expect(await parseXlsxBudget(await workbook([["Capítulo", "Resumen", "Importe"], ["01", "Movimiento de tierras", 341.32]]))).toBeNull();
  });
});

describe("copying, pure", () => {
  const line = (overrides: Partial<CopiedLine> = {}): CopiedLine => ({
    chapter: "05",
    sourceChapter: "Cubierta",
    code: "C.1",
    description: "Cubierta de panel sándwich",
    unit: "m2",
    quantity: 120,
    unitPrice: 45.67,
    note: "",
    ...overrides,
  });

  it("turns the document's selling prices into costs whose price comes back to them", () => {
    const [copied] = toCopyDraftLines([line()], DEFAULT_MARGINS);
    // 45,67 € × 0,75 = 34,2525 → 34,25 €, which sells again at 45,67 €.
    expect(copied).toMatchObject({ chapter: "05", code: "C.1", unit: "m2", quantity: 120, unitPriceCents: 3_425, documentCents: 548_040, unmapped: false, note: null });
    expect(unitPrice(copied!.unitPriceCents, DEFAULT_MARGINS)).toBe(4_567);
    // The PEC (unit price × quantity) matches the document's amount within the cent of the unit price.
    for (const pu of [0.01, 13.34, 99.99, 1234.56, 17.5]) {
      const [l] = toCopyDraftLines([line({ unitPrice: pu, quantity: 1 })], DEFAULT_MARGINS);
      expect(Math.abs(unitPrice(l!.unitPriceCents, DEFAULT_MARGINS) - Math.round(pu * 100))).toBeLessThanOrEqual(1);
    }
    // Other margins, other costs: 100 € at 10 % + 10 % costs 80 €.
    expect(toCopyDraftLines([line({ unitPrice: 100 })], { overheadBp: 1000, profitBp: 1000 })[0]!.unitPriceCents).toBe(8_000);
  });

  it("copies what the document lacks at 0, with a note; a line no chapter fits goes to 16; no description, no line", () => {
    const lines = toCopyDraftLines(
      [
        line({ chapter: null, code: "", unitPrice: null }),
        line({ chapter: null, code: "", quantity: -3 }),
        line({ description: "  " }),
        line({ unit: "", unitPrice: 2_000_000 }),
      ],
      DEFAULT_MARGINS,
    );
    expect(lines.map((l) => [l.chapter, l.code, l.unit, l.quantity, l.unitPriceCents, l.unmapped, l.note, l.documentCents])).toEqual([
      ["16", "16.01", "m2", 120, 0, true, "El documento no da el precio.", 0],
      // The document's own amounts, whatever the draft can hold: the total check shows the difference.
      ["16", "16.02", "m2", 0, 3_425, true, "Medición del documento: −3.", -13_701],
      ["05", "C.1", "ud", 120, 0, false, "Precio del documento: 2.000.000,00 €.", 24_000_000_000],
    ]);
  });

  it("places read rows by their number; splits them in four parts", () => {
    const rows = parseBc3Budget(new TextEncoder().encode(BC3)).rows;
    expect([0, 1, 2, 3].map((i) => copyPart(rows, i))).toEqual([
      { start: 0, items: rows.slice(0, 2) },
      { start: 2, items: rows.slice(2, 4) },
      { start: 4, items: rows.slice(4) },
      { start: 6, items: [] },
    ]);
    const placed = placedRows(rows, [{ partidas: [{ n: 0, cap: "1" }, { n: 1, cap: "01" }, { n: 2, cap: "02" }] }, { partidas: [{ n: 3, cap: "20" }, { n: 2, cap: "07" }] }]);
    // A chapter outside 01–19 or none: unplaced; a part answering for a row of another part is ignored.
    expect(placed.map((l) => l.chapter)).toEqual(["01", "01", "07", null, null]);
    expect([framerChapter(" 9 "), framerChapter("19"), framerChapter("20"), framerChapter("OP1"), framerChapter("")]).toEqual(["09", "19", null, null, null]);
  });

  it("keeps every line the groups read, once each, wherever they placed it", () => {
    const p = (cap: string, cod: string, capDocumento = "Cap") => ({ cap, cod, desc: `Partida ${cod}`, ud: "ud", med: 1, pu: 10, capDocumento, nota: "" });
    const groups: CopiedLines[] = [
      // C belongs to the second group's chapters; that group put it in the first's: kept all the same.
      { partidas: [p("01", "A"), p("07", "C"), p("", "X")], total: 0 },
      { partidas: [p("07", "B"), p("07", "B"), p("03", "C")], total: 1234.5 },
      // A again is the same line; the same text in another chapter of the document is another line.
      { partidas: [p("11", "A"), p("11", "A", "Zonas comunes")], total: 0 },
      { partidas: [p("", "Y"), p("16", "Z")], total: 0 },
    ];
    const lines = readLines(groups);
    expect(lines.map((l) => [l.chapter, l.code, l.sourceChapter])).toEqual([
      ["01", "A", "Cap"],
      ["07", "C", "Cap"],
      [null, "X", "Cap"],
      // Two equal lines within a group are two lines.
      ["07", "B", "Cap"],
      ["07", "B", "Cap"],
      ["11", "A", "Zonas comunes"],
      [null, "Y", "Cap"],
      ["16", "Z", "Cap"],
    ]);
    expect(statedTotal(groups)).toBe(1234.5);
    expect(statedTotal([groups[0]!])).toBeNull();
  });

  it("lists the total, the unplaced and the incomplete lines for review", () => {
    const chapter = (code: string, priceCents: number, lines: { lineageId: string; code: string; unitPriceCents: number }[] = []) =>
      ({ code, name: code, priceCents, lines: lines.map((l) => ({ ...l, description: "Partida", quantity: 2, source: "manual", note: "El documento no da el precio." })) }) as unknown as BudgetChapter;
    const copied = [{ lineageId: "a", code: "16.01", unitPriceCents: 500_00 }, { lineageId: "b", code: "16.02", unitPriceCents: 0 }];
    const checks = computeChecks({
      texts: { annex: [] } as never,
      chapters: [chapter("01", 1_000_00), chapter("16", 500_00, copied), chapter("20", 75_00, [{ lineageId: "c", code: "20.01", unitPriceCents: 0 }])],
      ratios: {},
      done: new Set(["copy:total"]),
      copy: { documentCents: 1_600_00, copiedCents: 1_500_00, unmapped: { a: "Varios" } },
    });
    expect(checks).toEqual([
      expect.objectContaining({ key: "copy:total", kind: "total", done: true, documentCents: 1_600_00, copiedCents: 1_500_00, draftCents: 1_500_00 }),
      expect.objectContaining({ key: "unmapped:a", kind: "unmapped", detail: "Varios", ref: "16.01", chapterCode: "16", done: false }),
      expect.objectContaining({ key: "incomplete:b", kind: "incomplete", detail: "El documento no da el precio.", ref: "16.02" }),
    ]);
    // A line is incomplete as it is now: once given its price, it is off the list.
    const priced = computeChecks({ texts: { annex: [] } as never, chapters: [chapter("16", 500_00, copied.map((l) => ({ ...l, unitPriceCents: 100 })))], ratios: {}, done: new Set(), copy: { documentCents: null, copiedCents: 0, unmapped: {} } });
    expect(priced.map((c) => c.kind)).toEqual(["total"]);
    expect(computeChecks({ texts: { annex: [] } as never, chapters: [], ratios: {}, done: new Set() })).toEqual([]);
  });
});

describe("startGeneration with an existing budget", () => {
  it("marks the run as a copy, and takes one budget only", async () => {
    const { tenant, project, ctx, documentIds } = await bc3Setup();

    const { generationId } = await svc.startGeneration(ctx, project.id, { documentIds });

    expect(await svc.getGeneration(ctx, project.id, generationId)).toMatchObject({ status: "queued", copy: true });
    const [row] = await db.select().from(budgetGenerations).where(eq(budgetGenerations.id, generationId));
    expect(row!.options).toMatchObject({ copy: true });
    await svc.cancelGeneration(ctx, project.id, generationId);

    const second = await createTestDocument(tenant.id, project.id, { title: "Otro", category: "budget", budgetInput: "existing", visibleToClient: false });
    await expect(svc.startGeneration(ctx, project.id, { documentIds: [...documentIds, second.id] })).rejects.toMatchObject({ code: "several_budgets", status: 400 });
    // Without it, an estimate as before.
    const { generationId: estimate } = await svc.startGeneration(ctx, project.id, { documentIds: [documentIds[0]] });
    expect(await svc.getGeneration(ctx, project.id, estimate)).toMatchObject({ copy: false });
  });

  it("never takes another tenant's budget", async () => {
    const { ctx, project } = await bc3Setup();
    const other = await bc3Setup();
    await expect(svc.startGeneration(ctx, project.id, { documentIds: other.documentIds })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("the pipeline copying an existing budget", () => {
  it("BC3: copies every line into its FRAMER chapter at cost, computes chapter 20 and lists what to review", async () => {
    fakeClaude();
    const { project, ctx, documentIds } = await bc3Setup();
    const { generationId } = await svc.startGeneration(ctx, project.id, { documentIds, reference: "041/2026" });

    const { revisionId } = await run(generationId);

    const { revision, generation } = await budgetService.getBudget(ctx, project.id);
    expect(revision).toMatchObject({ id: revisionId, number: 0, status: "draft", reference: "041/2026", overheadBp: 1600, profitBp: 900 });
    const linesOf = (code: string) => revision!.chapters.find((c) => c.code === code)!.lines.map((l) => [l.code, l.description, l.unit, l.quantity, l.unitPriceCents, l.source]);
    expect(linesOf("01")).toEqual([
      ["01.01", "Excavación en zanjas de cimentación, con medios mecánicos.", "m3", 3.1, 1_000, "manual"],
      ["01.02", "Transporte a vertedero", "m3", 75, 300, "manual"],
    ]);
    expect(linesOf("02")).toEqual([["02.01", "Hormigón HA-25", "m3", 10, 7_500, "manual"]]);
    // The document's contingency fits no chapter; the line without a price is copied at 0.
    expect(linesOf("16")).toEqual([
      ["03.01", "Imprevistos de la obra", "ud", 1, 37_500, "manual"],
      ["03.02", "Remates sin precio", "ud", 2, 0, "manual"],
    ]);
    // At the draft's margins, chapters 01–19 sell at exactly the document's total; chapter 20 is 5 % on top.
    const priced = revision!.chapters.filter((c) => c.code !== "20").reduce((sum, c) => sum + c.priceCents, 0);
    expect(priced).toBe(1_841_32);
    const contingency = revision!.chapters.find((c) => c.code === "20")!;
    expect(contingency.lines).toHaveLength(1);
    expect(contingency.totalCents).toBe(Math.round(revision!.costCents / 1.05 * 0.05));

    const [unplaced, unpriced] = revision!.chapters.find((c) => c.code === "16")!.lines;
    expect(revision!.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "copy:total", kind: "total", documentCents: 1_841_32, copiedCents: 1_841_32, draftCents: 1_841_32, done: false }),
        expect.objectContaining({ key: `unmapped:${unplaced!.lineageId}`, kind: "unmapped", detail: "Varios", chapterCode: "16" }),
        expect.objectContaining({ key: `incomplete:${unpriced!.lineageId}`, kind: "incomplete", detail: "El documento no da el precio." }),
        expect.objectContaining({ key: "annex:s1", kind: "assumption" }),
      ]),
    );
    expect(revision!.checks.filter((c) => c.kind === "estimated")).toEqual([]);
    // Ticked like any other check.
    await budgetService.updateRevision(ctx, project.id, revisionId, { reviewed: { key: "copy:total", done: true } });
    expect((await budgetService.getBudget(ctx, project.id)).revision!.checks.find((c) => c.kind === "total")!.done).toBe(true);

    // The log says it copied; Claude only placed the lines (three parts: the fourth had none).
    expect(generation).toMatchObject({ status: "succeeded", copy: true, revisionId });
    expect(generation!.log.map((l) => l.code)).toEqual(["reading", "read", "analysing", "analysed", "copying", "copied", "copying", "copied", "copying", "copied", "copying", "copied", "saved"]);
    expect(generation!.log.find((l) => l.code === "read")!.params).toEqual({ files: 2 });
    expect((await db.select({ purpose: aiUsage.purpose }).from(aiUsage)).map((u) => u.purpose).sort()).toEqual(["budget.extract", "budget.place.0", "budget.place.1", "budget.place.2"]);
    // Step 1 read the budget as context, and was told it is copied.
    const [extract] = vi.mocked(claude.structuredCall).mock.calls[0]!;
    const text = extract.content.map((b) => ("text" in b ? b.text : "")).join("\n");
    expect(text).toContain("Presupuesto existente · Presupuesto Arboleda:\n## Movimiento de tierras\n01.01 | Excavación en zanjas de cimentación, con medios mecánicos. | m3 | 3.1 | 13.33");
    expect(text).toContain("sus partidas se copian aparte");
  });

  it("PDF: Claude transcribes each group's chapters from the document, once each, and the total it states", async () => {
    const p = (cap: string, cod: string, med: number, pu: number) => ({ cap, cod, desc: `Partida ${cod}`, ud: "m2", med, pu, capDocumento: "Capítulo 1", nota: "" });
    fakeClaude((index) =>
      [
        { partidas: [p("03", "1.1", 100, 133.33), p("12", "1.2", 1, 4000)], total: 4_400 },
        { partidas: [], total: 4_400 },
        { partidas: [p("12", "1.2", 1, 4000)], total: 0 },
        { partidas: [p("", "1.3", 1, 66.67)], total: 0 },
      ][index]!,
    );
    const { project, ctx, documentIds } = await setup({ filename: "presupuesto.pdf", content: "%PDF-1.7 presupuesto", contentType: "application/pdf" });
    const { generationId } = await svc.startGeneration(ctx, project.id, { documentIds });

    await run(generationId);

    const { revision } = await budgetService.getBudget(ctx, project.id);
    const lines = revision!.chapters.flatMap((c) => c.lines.filter((l) => l.source !== "computed").map((l) => [c.code, l.code, l.quantity, l.unitPriceCents]));
    expect(lines).toEqual([
      ["03", "1.1", 100, 10_000],
      ["12", "1.2", 1, 300_000],
      ["16", "1.3", 1, 5_000],
    ]);
    expect(revision!.checks.find((c) => c.kind === "total")).toMatchObject({ documentCents: 440_000, copiedCents: 1_333_300 + 400_000 + 6_667, draftCents: 1_333_300 + 400_000 + 6_667 });
    // The PDF went once to the Files API; every part sends it first, then the cached rules, then its own chapters.
    expect(claude.uploadFile).toHaveBeenCalledTimes(2);
    const copies = vi.mocked(claude.structuredCall).mock.calls.filter(([, context]) => context.purpose.startsWith("budget.copy."));
    expect(copies).toHaveLength(4);
    const [options] = copies[3]!;
    expect(options.content[0]).toMatchObject({ type: "document", source: { type: "file", file_id: "file_Presupuesto Arboleda.pdf" }, title: "Presupuesto existente · Presupuesto Arboleda" });
    expect(options.content[1]).toMatchObject({ cache_control: { type: "ephemeral" } });
    expect(options.content[2]).toMatchObject({ text: expect.stringContaining("Copia también, con cap = \"\"") });
  });

  it("fails in words when the budget has no lines to copy", async () => {
    fakeClaude();
    const { project, ctx, documentIds } = await setup({ filename: "presupuesto.bc3", content: "~V|SOFT|FIEBDC-3/2016|ANSI|\r\n~C|OBRA##||Vacío|0|", contentType: "application/octet-stream" });
    const { generationId } = await svc.startGeneration(ctx, project.id, { documentIds });

    await expect(prepareInputs(generationId)).rejects.toMatchObject({ code: "empty_budget" });
  });
});
