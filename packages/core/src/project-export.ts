import { db, desc, eq, projectExports, users } from "@repo/db";
import { requireAdmin, type Ctx } from "./context";
import type { ProjectExportInfo, ProjectExportSize } from "./contract";
import { invalid } from "./errors";
import { formatDateTime, formatFileSize } from "./format";
import { listHitos } from "./hitos";
import { parse } from "./inputs/fields";
import { projectExportSchema } from "./inputs/project-export";
import { todayInSpain } from "./obra-calc";
import { userName, userNamesById } from "./obra-data";
import { hasDeleted, loadFileRecords, loadProjectRecords, NOT_EXPORTED, withoutDeleted, type ProjectRecords } from "./project-export-data";
import { FOLDERS, planFiles, splitParts, totalBytes, type ExportFile } from "./project-export-files";
import { projectSheets, workbook } from "./project-export-sheets";
import type { Tx } from "./project-client";
import { requireProject, type StoredFile } from "./project-files";
import { storedFiles, zipName, zipStream, type ZipEntry } from "./zip-stream";

// ─── Downloading a whole project ──────────────────────────────────────────────
// An admin takes everything the platform holds of one project as a ZIP: its
// files in folders a person can read (./project-export-files), its records as an
// Excel workbook (./project-export-sheets) and, in full, as JSON. It is the
// company's own archive, with costs, margins and personal data: never for the
// client, which is why only admins get it and each download is recorded.
//
// The ZIP is built while it downloads and never stored. A big project comes in
// parts, each a ZIP of its own; the records go in the first.
// ─────────────────────────────────────────────────────────────────────────────

/** Reads the project at one moment, on one connection. */
const snapshot = <T>(read: (tx: Tx) => Promise<T>) => db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });

const sizeOf = (files: ExportFile[]): ProjectExportSize => ({
  files: files.length,
  sizeBytes: totalBytes(files),
  parts: splitParts(files).map((part) => ({ files: part.length, sizeBytes: totalBytes(part) })),
});

/** What a download is called unless the admin names it: the project and the day. */
const defaultName = (ref: string, at: Date) => `${zipName(ref)}_${todayInSpain(at)}`;

/** What a download of the project would hold, and who took the last one. */
export async function getExportInfo(ctx: Ctx, projectId: string): Promise<ProjectExportInfo> {
  requireAdmin(ctx);
  const project = await requireProject(ctx.tenantId, projectId);
  const [records, [last]] = await Promise.all([
    snapshot((tx) => loadFileRecords(tx, ctx.tenantId, projectId)),
    db
      .select({ at: projectExports.createdAt, by: userName })
      .from(projectExports)
      .leftJoin(users, eq(users.id, projectExports.createdById))
      .where(eq(projectExports.projectId, projectId))
      .orderBy(desc(projectExports.createdAt))
      .limit(1),
  ]);
  const files = planFiles(records, { includeDeleted: true });
  return {
    name: defaultName(project.ref, new Date()),
    size: sizeOf(files.filter((f) => !f.deleted)),
    withDeleted: hasDeleted(records) ? sizeOf(files) : null,
    last: last ? { at: last.at.toISOString(), by: last.by } : null,
  };
}

/** What a row keeps for the server alone, at whatever depth: where files are stored, their hashes, other services' ids. */
const INTERNAL = /^(pathname|.+Pathname|sha256|claudeFileId|workflowRunId)$/;

/** Every row in full, for a program or for what the workbook leaves out. */
function dataFile(records: ProjectRecords, parts: ExportFile[][], generatedAt: Date) {
  const { users: people, ...rows } = records;
  // An AI run's state is its working memory (what it uploaded where), not the project's.
  const tables = { ...rows, budgetGenerations: rows.budgetGenerations.map(({ state: _, ...run }) => run) };
  const archivos = parts.flatMap((files, i) => files.map((f) => ({ ruta: f.path, parte: i + 1, tabla: f.table, registro: f.id, bytes: f.sizeBytes })));
  return JSON.stringify(
    { generado: generatedAt.toISOString(), noIncluido: NOT_EXPORTED, personas: people, archivos, tablas: tables },
    (key, value: unknown) => (INTERNAL.test(key) ? undefined : value),
    1,
  );
}

const filesOf = (count: number) => (count === 1 ? "1 archivo" : `${count} archivos`);

function readme(p: { ref: string; by: string; at: Date; part: number; parts: ExportFile[][]; includeDeleted: boolean; missing: string[] }) {
  const files = p.parts.flat();
  return [
    `Proyecto ${p.ref}`,
    `Descargado el ${formatDateTime(p.at, "es")} por ${p.by}.`,
    ...(p.parts.length > 1
      ? [`Parte ${p.part} de ${p.parts.length}. Si el proyecto cambia entre la descarga de una parte y otra, descárgalas todas de nuevo.`]
      : []),
    "",
    "USO INTERNO. Contiene costes, márgenes, precios de proveedores y datos personales: no lo envíes al cliente.",
    "",
    "Contenido",
    `- datos.xlsx: los datos del proyecto, una hoja por tema${p.parts.length > 1 ? " (en la parte 1)" : ""}.`,
    `- datos.json: los mismos datos completos, tal como los guarda la plataforma${p.parts.length > 1 ? " (en la parte 1)" : ""}.`,
    ...Object.values(FOLDERS).map((folder) => {
      return `- ${folder}: ${filesOf(files.filter((f) => f.path.startsWith(`${folder}/`)).length)}.`;
    }),
    ...(p.includeDeleted ? [`- Eliminados: ${filesOf(files.filter((f) => f.deleted).length)} de registros eliminados.`] : []),
    ...(files.length > 0 ? [`En total, ${filesOf(files.length)} (${formatFileSize(totalBytes(files), "es")}).`] : []),
    "",
    "No incluido",
    "- Los documentos médicos de los trabajadores (aptitud médica, renuncia a la vigilancia de la salud).",
    "- Las cuentas bancarias de los proveedores y las remesas bancarias.",
    "- El historial de cambios de cada subcontrata, que es de todas sus obras.",
    "- Contraseñas y datos de acceso.",
    ...(p.includeDeleted ? [] : ["- Los registros eliminados y sus archivos (el historial sí menciona que existieron)."]),
    ...(p.missing.length > 0 ? ["", "ARCHIVOS QUE NO SE HAN ENCONTRADO", ...p.missing.map((path) => `- ${path}`)] : []),
    "",
  ].join("\r\n");
}

/** The project's records, as the ZIP's first two files. */
async function dataEntries(ctx: Ctx, projectId: string, records: ProjectRecords, parts: ExportFile[][], at: Date): Promise<ZipEntry[]> {
  const xlsx = await workbook(projectSheets(records, await listHitos(ctx, projectId)));
  const json = dataFile(records, parts, at);
  return [
    { path: "datos.xlsx", open: async () => new Blob([xlsx]).stream() },
    { path: "datos.json", open: async () => new Blob([json]).stream() },
  ];
}

/**
 * A part of the project's download, as a ZIP that is built while it is read.
 * Input: { part (1 by default), deleted ("1": the deleted records too, their
 * files under "Eliminados"), name (the ZIP's, with or without ".zip"; blank: the
 * project and the day) }. The download is recorded as it starts.
 */
export async function exportProject(ctx: Ctx, projectId: string, input: Record<string, unknown> = {}): Promise<Omit<StoredFile, "sizeBytes">> {
  requireAdmin(ctx);
  const project = await requireProject(ctx.tenantId, projectId);
  const { part, deleted: includeDeleted, name } = parse(projectExportSchema, input);

  // The records go in the first part: the others only need what places the files.
  const full = part === 1 ? await snapshot((tx) => loadProjectRecords(tx, ctx.tenantId, projectId)) : null;
  const records = full ?? (await snapshot((tx) => loadFileRecords(tx, ctx.tenantId, projectId)));
  const parts = splitParts(planFiles(records, { includeDeleted }));
  const files = parts[part - 1];
  if (!files) throw invalid();

  const at = new Date();
  const [names, data] = await Promise.all([
    userNamesById(ctx.tenantId, [ctx.userId]),
    full ? dataEntries(ctx, projectId, includeDeleted ? full : withoutDeleted(full), parts, at) : [],
  ]);
  await db.insert(projectExports).values({
    tenantId: ctx.tenantId,
    projectId,
    part,
    parts: parts.length,
    includesDeleted: includeDeleted,
    files: files.length,
    sizeBytes: totalBytes(files),
    createdById: ctx.userId,
  });

  const body = zipStream([...data, ...storedFiles(files)], (missing) => ({
    path: "LEEME.txt",
    text: readme({ ref: project.ref, by: names.get(ctx.userId) ?? "", at, part, parts, includeDeleted, missing }),
  }));
  const suffix = parts.length > 1 ? `_parte-${part}-de-${parts.length}` : "";
  const chosen = name?.replace(/\.zip$/i, "").trim();
  return { filename: `${chosen ? zipName(chosen) : defaultName(project.ref, at)}${suffix}.zip`, contentType: "application/zip", body };
}
