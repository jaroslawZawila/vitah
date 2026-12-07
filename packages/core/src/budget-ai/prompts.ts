import { CHAPTER_NAMES } from "../budget-template";
import type { BudgetQuality } from "../contract";
import { priceBaseForChapters } from "../price-base";

// ─── Prompts ──────────────────────────────────────────────────────────────────
// features/budget/PROMPTS_IA.md §1, step by step. The answers' shapes are
// enforced by structured outputs (schemas.ts), so the prompts describe what
// to put in each field rather than how to write JSON.
// ─────────────────────────────────────────────────────────────────────────────

const ROLE =
  "Eres el técnico de presupuestos de FRAMER, constructora de viviendas industrializadas con estructura Steel Frame " +
  "(perfiles S350GD Magnelis, paneles Thermochip, aerotermia, suelo radiante, VMC).";

/** Chapters as the prompts name them: "01 Actuaciones previas…; 02 Cimentación…". */
const chapterList = (codes: readonly string[]) => codes.map((code) => `${code} ${CHAPTER_NAMES[code]}`).join("; ");

export const QUALITY_TEXT: Record<BudgetQuality, string> = {
  framer: "Memoria de calidades FRAMER estándar",
  project: "Respetar las calidades del proyecto",
};

/**
 * Step 1: read the project's documents (attached before this text). `copying`:
 * one of them is an existing budget, whose lines are copied apart (CV-06).
 */
export function extractionPrompt(hasMeasurements: boolean, copying = false) {
  const criterion = copying
    ? "Se ha facilitado un presupuesto existente («Presupuesto existente»): sus partidas, mediciones y precios se copian tal cual en el borrador. Dilo, y que las mediciones son las de ese presupuesto."
    : hasMeasurements
      ? "Se ha facilitado el estado de mediciones: explica cómo se ha contrastado con los planos."
      : "No se ha facilitado el estado de mediciones: di que se ha medido sobre los planos acotados, que las mediciones son estimativas y que el Capítulo 20 (Imprevistos) absorbe las desviaciones.";
  return {
    system: `${ROLE} Lees la documentación de un proyecto y extraes los datos para presupuestarlo y redactar su presupuesto.`,
    instruction: [
      "Lee la documentación adjunta de este proyecto (y las imágenes de sus planos) y extrae los datos para presupuestarlo.",
      ...(copying ? ["Entre los documentos hay un presupuesto existente de esta obra («Presupuesto existente»): sus partidas se copian aparte; aquí extrae los datos del proyecto, también de él."] : []),
      "",
      "- datos, superficies, recuento y mediciones: lo que dicen los documentos. Usa 0 o \"\" cuando un dato no aparezca y explícalo en supuestos. No inventes nombres ni referencias.",
      "- sistema: resumen del sistema constructivo y calidades del proyecto en 5-8 líneas.",
      "- incoherencias: contradicciones entre documentos (título corto + qué dice cada documento y cómo conviene presupuestarlo).",
      "- supuestos: datos que faltan y cómo se han supuesto (título corto + explicación).",
      "- portada: textos para la portada del presupuesto: programa (estancias), base (proyecto de referencia, autor y fecha, adaptado al sistema FRAMER Steel Frame conforme a la Memoria de Calidad FRAMER 4.0), alcance y sistemaConstructivo (2-4 líneas cada uno).",
      "- justificacion: la justificación técnica de la adaptación del proyecto al sistema Steel Frame: una introducción y un apartado por elemento que cambia o se conserva (estructura vertical, cubierta, cimentación y forjado sanitario, envolvente, instalaciones, carpintería, elementos no ejecutados en Steel Frame…), cada uno con un título corto y un párrafo técnico.",
      `- criterioMedicion: de dónde salen las mediciones. ${criterion}`,
      "- notasCapitulo: para los capítulos que cambian respecto al proyecto, una nota de 1-2 frases (p. ej. \"Sustituye a los pilares de hormigón… \"), con el código del capítulo FRAMER (01–19).",
      "- noIncluido: gastos que no incluye el presupuesto, adaptados a este proyecto (geotécnico, honorarios, licencia e ICIO, IVA, acometidas, mobiliario…), cada uno en una frase que empieza por el concepto.",
      "",
      `Capítulos FRAMER: ${chapterList(Object.keys(CHAPTER_NAMES))}.`,
    ].join("\n"),
  };
}

export const GROUPS = [
  ["01", "02", "03", "04", "05"],
  ["06", "07", "08", "09", "10"],
  ["11", "12", "13", "14", "15"],
  ["16", "17", "18", "19"],
] as const;

/** Steps 2–5: the system prompt and the part every group shares (cached). */
export function groupPrompt(quality: BudgetQuality, extracted: unknown, measurements: string) {
  return {
    system: `${ROLE} Generas las partidas de un presupuesto adaptando el proyecto al sistema FRAMER (${QUALITY_TEXT[quality]}).`,
    shared: [
      `DATOS DEL PROYECTO (JSON): ${JSON.stringify(extracted)}`,
      measurements ? `MEDICIONES DEL PROYECTO:\n${measurements}` : "MEDICIONES DEL PROYECTO: no se han facilitado; mide con los datos y superficies.",
    ].join("\n\n"),
  };
}

/** One group's instruction and its slice of the price base. */
export function groupInstruction(chapters: readonly string[]) {
  const base = priceBaseForChapters([...chapters])
    .map((item) => `${item.code} | ${item.description} | ${item.unit} | ${(item.unitPriceCents / 100).toFixed(2)}`)
    .join("\n");
  return [
    `Genera las partidas de los capítulos ${chapterList(chapters)}.`,
    "Reglas:",
    "- Usa las partidas de la BASE DE PRECIOS FRAMER 2026 siempre que encajen, con su código, unidad y P.U. (los P.U. son costes de ejecución, sin gastos generales ni beneficio industrial: se suman aparte en el resumen; no añadas nada). fuente = \"base\".",
    "- Las mediciones salen de los datos, superficies y mediciones del proyecto. Si estimas una medición, dilo en nota; si no, nota = \"\".",
    "- Si hace falta una partida que no está en la base, créala con código del capítulo y .9x (p. ej. 06.91), P.U. de coste de mercado razonable (sin gastos generales ni beneficio) y fuente = \"estimado\".",
    "- No incluyas imprevistos (el capítulo 20 se calcula aparte). Un capítulo puede quedar sin partidas si el proyecto no lo necesita.",
    "- desc: la descripción completa de la unidad de obra, adaptada a este proyecto.",
    "",
    "BASE DE PRECIOS (código | descripción | ud | P.U. de coste €):",
    base,
  ].join("\n");
}

// ─── Copying an existing budget (CV-06) ──────────────────────────────────────

/** FRAMER's chapters a copied line may go in: 01–19 (20 is computed). */
const COPY_CHAPTERS = GROUPS.flat();
const NO_FIT = "imprevistos, un descuento u otra partida que no encaja en ningún capítulo";

/** The longest description the placing prompt shows of a line (the chapter is decided by its start). */
const PLACE_DESCRIPTION = 300;

/** A part of a budget read without the AI: which FRAMER chapter each line goes in (`start`: the first line's number). */
export function placementPrompt(rows: { chapter: string; code: string; unit: string; description: string }[], start: number) {
  return {
    system: `${ROLE} Colocas las partidas de un presupuesto existente en los capítulos FRAMER, sin cambiar nada de ellas.`,
    instruction: [
      "Estas partidas son de un presupuesto existente de la obra, que se copia tal cual en el borrador FRAMER. Di en qué capítulo FRAMER va cada una (n).",
      "Reglas:",
      "- Decide por el capítulo del documento y la descripción de la partida.",
      `- cap: el código del capítulo FRAMER (01–19); "" si es ${NO_FIT}.`,
      "- Una entrada por cada n de la lista, ni más ni menos.",
      "",
      `Capítulos FRAMER: ${chapterList(COPY_CHAPTERS)}.`,
      "",
      "PARTIDAS (n | capítulo del documento | código | ud | descripción):",
      ...rows.map((row, i) =>
        [start + i, row.chapter, row.code, row.unit, row.description.replace(/\s+/g, " ").slice(0, PLACE_DESCRIPTION)].join(" | "),
      ),
    ].join("\n"),
  };
}

/** A budget the AI reads (attached before `shared`, which every group sends the same and caches). */
export function copyPrompt() {
  return {
    system: `${ROLE} Copias un presupuesto existente al modelo FRAMER: transcribes sus partidas tal cual, sin estimar ni cambiar nada.`,
    shared: [
      "El documento «Presupuesto existente» es un presupuesto ya hecho de esta obra. Se copia en el borrador tal cual: cada partida con su código, descripción, unidad, medición y precio unitario como los da el documento.",
      "Reglas:",
      "- No inventes, no estimes y no corrijas nada. Si el documento no da la medición o el precio de una partida, pon 0 y dilo en nota; si no, nota = \"\".",
      "- cod, desc, ud: los del documento (desc, la descripción completa de la partida). med: la medición total de la partida. pu: el precio unitario en € tal como lo imprime el documento, sin IVA.",
      "- capDocumento: el capítulo del documento en el que está la partida.",
      "- Copia solo partidas: ni títulos, ni subtotales de capítulo, ni gastos generales, beneficio industrial, IVA o totales.",
      "- cap: el capítulo FRAMER (01–19) en el que va la partida por su contenido. Cada partida va en un solo capítulo.",
      "- total: el total del presupuesto sin IVA que imprime el documento (0 si no lo da).",
      "",
      `Capítulos FRAMER: ${chapterList(COPY_CHAPTERS)}.`,
    ].join("\n"),
  };
}

/** One group's part of the copy; the last group also takes the lines that fit no chapter. */
export function copyInstruction(chapters: readonly string[], last: boolean) {
  return [
    `Copia las partidas del documento que van en los capítulos ${chapterList(chapters)}.`,
    last ? `Copia también, con cap = "", las partidas que no van en ningún capítulo FRAMER 01–19 (${NO_FIT}).` : "Deja fuera las de los demás capítulos.",
  ].join(" ");
}
