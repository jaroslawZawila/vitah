import ExcelJS from "exceljs";
import { foldAccents } from "../format";

// ─── Measurements and existing budgets ────────────────────────────────────────
// A project's "estado de mediciones" arrives as BC3 (FIEBDC-3) or Excel. Both
// become rows first, then text for the prompt: the rows are what could later
// come from the database instead of a file (TECH_DESIGN §6.3). An existing
// budget (CV-06) is read the same way with each line's unit price, so it is
// copied without the AI reading its figures; only an Excel budget whose
// columns can't be told apart goes to the AI as text.
// ─────────────────────────────────────────────────────────────────────────────

export type MeasurementRow = { chapter: string; code: string; description: string; unit: string; quantity: number };

/** One line of an existing budget: its measurement and the unit price the document gives it (€, null without one). */
export type BudgetRow = MeasurementRow & { unitPrice: number | null };

/** An existing budget read without the AI: its lines, and the total it states (€, null when it gives none). */
export type ExistingBudget = { rows: BudgetRow[]; total: number | null };

const numberOf = (raw: string | undefined) => {
  const value = Number((raw ?? "").replace(",", "."));
  return Number.isFinite(value) ? value : 0;
};

/** Older BC3 files are Windows-1252 ("ANSI"); newer ones may be UTF-8, which never decodes by accident. */
function decodeBc3(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

type Bc3Concept = { unit: string; summary: string; price: number | null };

/**
 * FIEBDC-3: records start with `~`, fields are split by `|` and sub-fields by
 * `\`. ~C gives each concept's unit, summary and price (chapters' codes end in
 * `#`, the root's in `##`; of several prices, the first), ~T its long text, ~D
 * the children of a concept with their yield, ~M a child's measured total.
 * Measured totals win over yields. A line's price is its own, else what its
 * decomposition adds up to; the root's price is the budget's total.
 */
function readBc3(bytes: Uint8Array) {
  const text = decodeBc3(bytes);
  const records = text.split("~").map((r) => r.replace(/[\r\n]+$/g, "").split("|"));
  const concepts = new Map<string, Bc3Concept>();
  const texts = new Map<string, string>();
  const children = new Map<string, { code: string; quantity: number }[]>();
  const measured = new Map<string, number>();
  const clean = (code: string) => code.replace(/#+$/, "").trim();

  for (const [type, ...fields] of records) {
    if (type === "C") {
      const codes = (fields[0] ?? "").split("\\").filter(Boolean);
      const price = (fields[3] ?? "").split("\\")[0]?.trim();
      for (const code of codes) {
        concepts.set(clean(code), { unit: fields[1] ?? "", summary: (fields[2] ?? "").trim(), price: price ? numberOf(price) : null });
      }
    } else if (type === "T") {
      texts.set(clean(fields[0] ?? ""), (fields[1] ?? "").trim());
    } else if (type === "D") {
      const parent = clean(fields[0] ?? "");
      const parts = (fields[1] ?? "").split("\\");
      const list: { code: string; quantity: number }[] = [];
      for (let i = 0; i < parts.length; i += 3) {
        const code = clean(parts[i] ?? "");
        if (!code) continue;
        // FACTOR and RENDIMIENTO are both optional, 1 when empty.
        const factor = parts[i + 1] ? numberOf(parts[i + 1]) : 1;
        list.push({ code, quantity: factor * (parts[i + 2] ? numberOf(parts[i + 2]) : 1) });
      }
      children.set(parent, list);
    } else if (type === "M") {
      const [parent, child] = (fields[0] ?? "").split("\\");
      if (child) measured.set(`${clean(parent ?? "")}/${clean(child)}`, numberOf(fields[2]));
    }
  }

  // A price of 0 with a decomposition is the decomposition's; each concept worked out once.
  const prices = new Map<string, number | null>();
  const priceOf = (code: string, depth: number): number | null => {
    if (prices.has(code)) return prices.get(code)!;
    const own = concepts.get(code)?.price ?? null;
    const parts = children.get(code);
    const price = own || !parts || depth > 8 ? own : parts.reduce((sum, child) => sum + child.quantity * (priceOf(child.code, depth + 1) ?? 0), 0);
    prices.set(code, price);
    return price;
  };

  const rows: (BudgetRow & { text: string | null })[] = [];
  const childCodes = new Set([...children.values()].flatMap((list) => list.map((c) => c.code)));
  const root = [...children.keys()].find((code) => !code.includes(".") && !childCodes.has(code));
  const visit = (parent: string, chapter: string, depth: number) => {
    for (const child of children.get(parent) ?? []) {
      const concept = concepts.get(child.code);
      if (children.has(child.code) && depth < 6 && !concept?.unit) {
        visit(child.code, concept?.summary ?? child.code, depth + 1);
        continue;
      }
      rows.push({
        chapter,
        code: child.code,
        description: concept?.summary ?? "",
        unit: concept?.unit ?? "",
        quantity: measured.get(`${parent}/${child.code}`) ?? child.quantity,
        unitPrice: priceOf(child.code, 0),
        text: texts.get(child.code) || null,
      });
    }
  };
  if (root) visit(root, concepts.get(root)?.summary ?? "", 0);
  return { rows, total: (root && concepts.get(root)?.price) || null };
}

/** A BC3's measurements: each line's code, summary, unit and quantity. */
export function parseBc3(bytes: Uint8Array): MeasurementRow[] {
  return readBc3(bytes).rows.map(({ chapter, code, description, unit, quantity }) => ({ chapter, code, description, unit, quantity }));
}

/** A BC3 budget (with prices): each line described by its long text when it has one. */
export function parseBc3Budget(bytes: Uint8Array): ExistingBudget {
  const { rows, total } = readBc3(bytes);
  return { rows: rows.map(({ text, ...row }) => ({ ...row, description: text ?? row.description })), total };
}

async function loadWorkbook(bytes: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return workbook;
}

/** A cell's value as text (a formula's result, rich text joined, a link's text). */
function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "object") return String(v);
  if ("result" in v) return cellText(v.result);
  if ("richText" in v) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join("");
  if ("text" in v) return cellText(v.text);
  return "";
}

/** Each sheet of a workbook as rows of text cells (the model reads the columns). */
export async function parseXlsx(bytes: Uint8Array): Promise<string> {
  const workbook = await loadWorkbook(bytes);
  const sheets: string[] = [];
  workbook.eachSheet((sheet) => {
    const lines: string[] = [];
    sheet.eachRow((row) => {
      const values = (row.values as unknown[]).slice(1).map(cellText);
      if (values.some((v) => v.trim())) lines.push(values.join(" | "));
    });
    sheets.push(`## ${sheet.name}\n${lines.join("\n")}`);
  });
  return sheets.join("\n\n");
}

/**
 * A number as a Spanish budget writes it: a numeric cell as it is; text with
 * its thousands dots and decimal comma ("1.234,56 €"), or the other way round
 * when the dot comes last. Null when it isn't one.
 */
export function amountOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "object" && v !== null && "result" in v) return amountOf(v.result);
  let text = cellText(v).replace(/[€\s]/g, "");
  if (!/^-?[\d.,]*\d[\d.,]*$/.test(text)) return null;
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma > dot) text = text.replaceAll(".", "").replace(",", ".");
  else if (comma >= 0) text = text.replaceAll(",", "");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replaceAll(".", "");
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** The headings a budget's columns go by (accents and case aside); each heading takes the first that matches. */
const COLUMNS = [
  ["unit", /^(ud|uds|ud\.|u|un|unid|unidad|unidades|u\.?m\.?)$/],
  ["quantity", /cantidad|medicion|^med\.?$/],
  ["price", /precio|^p\.? ?u\.?$|unitario/],
  ["amount", /importe|total|parcial/],
  ["code", /codigo|^cod\.?$|^ref|^n[º°o]\.?$|^item$|^partida$/],
  ["description", /descripcion|resumen|concepto|denominacion|unidad de obra|^texto$/],
] as const;
type Column = (typeof COLUMNS)[number][0];

const headingText = (cell: unknown) => foldAccents(cellText(cell)).trim();

/** A sheet's heading row (within its first 30) and where each column is, when it names a description, a quantity and a price. */
function headingRow(rows: unknown[][]): { at: number; columns: Partial<Record<Column, number>> } | null {
  for (const [at, cells] of rows.slice(0, 30).entries()) {
    const columns: Partial<Record<Column, number>> = {};
    cells.forEach((cell, i) => {
      const text = headingText(cell);
      const match = text ? COLUMNS.find(([column, pattern]) => columns[column] === undefined && pattern.test(text)) : undefined;
      if (match) columns[match[0]] = i;
    });
    if (columns.description !== undefined && columns.quantity !== undefined && columns.price !== undefined) return { at, columns };
  }
  return null;
}

/** A subtotal or total row of the document, never a line. */
const TOTAL_ROW = /^(total|suma|subtotal)\b/i;

/** A text that reads as a chapter's title (never more of a line's description): "CAPÍTULO 02 …" or all in capitals. */
const isTitle = (text: string) => /^cap[ií]tulo\b/i.test(text) || (text === text.toUpperCase() && /\p{Lu}/u.test(text));

/**
 * An Excel budget read without the AI, when one of its sheets has a heading
 * row naming a description, a quantity and a unit price (the code, unit and
 * amount too, when there): each row with a quantity or a price is a line, a
 * row with only a text is a chapter (or, right after a line, with no code or
 * unit of its own and not written as a title, more of that line's
 * description); totals are skipped. A line without a price takes its amount ÷
 * its quantity. A sheet that only repeats lines already read (a workbook with
 * the budget twice) is left out. The total is the sum of the lines' amounts.
 * Null when no sheet reads so: the AI reads it then.
 */
export async function parseXlsxBudget(bytes: Uint8Array): Promise<ExistingBudget | null> {
  const workbook = await loadWorkbook(bytes);
  const rows: BudgetRow[] = [];
  const seen = new Set<string>();
  let total = 0;
  workbook.eachSheet((sheet) => {
    const cells: unknown[][] = [];
    sheet.eachRow((row, number) => {
      cells[number - 1] = (row.values as unknown[]).slice(1);
    });
    const found = headingRow(Array.from(cells, (row) => row ?? []));
    if (!found) return;
    const { columns } = found;
    const at = (row: unknown[], column: Column) => (columns[column] === undefined ? undefined : row[columns[column]]);
    let chapter = sheet.name;
    let last: BudgetRow | null = null;
    const sheetRows: { row: BudgetRow; amount: number }[] = [];
    for (const row of cells.slice(found.at + 1)) {
      if (!row) continue;
      const description = cellText(at(row, "description")).trim();
      const code = cellText(at(row, "code")).trim();
      const unit = cellText(at(row, "unit")).trim();
      const quantity = amountOf(at(row, "quantity"));
      const price = amountOf(at(row, "price"));
      const amount = amountOf(at(row, "amount"));
      if (!description || TOTAL_ROW.test(description) || TOTAL_ROW.test(code)) {
        last = null;
        continue;
      }
      if (quantity === null && price === null) {
        if (last && !code && !unit && amount === null && !isTitle(description)) {
          last.description = `${last.description}\n${description}`;
        } else {
          chapter = description;
          last = null;
        }
        continue;
      }
      const unitPrice = price ?? (amount !== null && quantity ? amount / quantity : null);
      last = { chapter, code, description, unit, quantity: quantity ?? 0, unitPrice };
      sheetRows.push({ row: last, amount: amount ?? (quantity ?? 0) * (unitPrice ?? 0) });
    }
    const key = ({ row }: { row: BudgetRow }) => [row.code, row.description, row.quantity, row.unitPrice].join("|");
    if (sheetRows.every((r) => seen.has(key(r)))) return;
    for (const r of sheetRows) {
      seen.add(key(r));
      rows.push(r.row);
      total += r.amount;
    }
  });
  return rows.length > 0 ? { rows, total: Math.round(total * 100) / 100 } : null;
}

/** Rows as the prompt shows them: one per line, grouped by chapter (and, for a budget, each line's unit price). */
export function measurementText(rows: (MeasurementRow & Partial<BudgetRow>)[], { prices = false } = {}) {
  const lines: string[] = [];
  let chapter: string | null = null;
  for (const row of rows) {
    if (row.chapter !== chapter) {
      chapter = row.chapter;
      lines.push(`## ${chapter}`);
    }
    const price = prices ? ` | ${row.unitPrice ?? ""}` : "";
    lines.push(`${row.code} | ${row.description} | ${row.unit} | ${row.quantity}${price}`);
  }
  return lines.join("\n");
}
