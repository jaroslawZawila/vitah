import { strToU8, zipSync } from "fflate";
import {
  and,
  budgetRevisions,
  db,
  desc,
  eq,
  inArray,
  projects,
  salesContractFiles,
  salesContracts,
  sql,
  tenants,
  users,
} from "@repo/db";
import { projectClientNames, projectIdentity } from "./budget-identity";
import { markChanged } from "./changes";
import { requireAdministration, type Ctx } from "./context";
import { requestSigningInvoices } from "./hitos";
import {
  MAX_DOCUMENT_BYTES,
  type ContractList,
  type SalesContractDetail,
  type SalesContractFileKind,
} from "./contract";
import { formatMoney, formatPercent } from "./format";
import { parse } from "./inputs/fields";
import { contractFileSchema, contractSignedSchema } from "./inputs/contracts";
import { fail, loadObra, loadObraSummaries, requireProject, userName, userNamesById } from "./obra-data";
import { inLiveProject, projectsInTenant, type Tx } from "./project-client";
import {
  isPdf,
  openStoredFile,
  projectFolder,
  sha256Hex,
  storeFiles,
  UnusedFiles,
  uploadedName,
  type StoredFile,
} from "./project-files";

// ─── Ventas › Contratos ──────────────────────────────────────────────────────
// The contract with the client, one per revision the técnico marked as accepted. «Generar contrato» makes it, with
// its first Word from the template (packages/core/src/contracts.ts › `contractDocx`: a provisional one until the
// company's own is supplied), filled with the client, the obra, the accepted revision, its price and its payment
// hitos, and room for both signatures. The Word is edited outside and uploaded again as a new version; the copy
// signed by both parties is uploaded too, and Administración confirms both signatures before it is «Firmado».
// Nothing is ever replaced or deleted; a later revision never changes a contract (annexes do). Administración,
// admins and managers write; every staff member reads.
// ─────────────────────────────────────────────────────────────────────────────

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// ─── The Word ────────────────────────────────────────────────────────────────

const xml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A paragraph: `bold` for headings. */
const para = (text: string, { bold = false, size }: { bold?: boolean; size?: number } = {}) =>
  `<w:p><w:r>${bold || size ? `<w:rPr>${bold ? "<w:b/>" : ""}${size ? `<w:sz w:val="${size}"/>` : ""}</w:rPr>` : ""}<w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;

export type ContractFacts = {
  company: string;
  client: string;
  projectRef: string;
  address: string;
  revisionNumber: number;
  acceptedOn: string | null;
  amountCents: number;
  vatRateBp: number;
  hitos: { code: string; name: string; pctBp: number; amountCents: number }[];
};

/**
 * The contract as a Word document (.docx), from the provisional template: the company's own template replaces
 * this text once supplied. Every fact comes from the accepted revision; nothing is invented.
 */
export function contractDocx(facts: ContractFacts): Uint8Array {
  const money = (cents: number) => formatMoney(cents, "es");
  const body = [
    para("CONTRATO DE EJECUCIÓN DE OBRA", { bold: true, size: 32 }),
    para("Plantilla provisional: se sustituirá por la plantilla corporativa de la empresa.", { size: 16 }),
    para(""),
    para("REUNIDOS", { bold: true }),
    para(`De una parte, ${facts.company}, en adelante «la empresa».`),
    para(`De otra parte, ${facts.client}, en adelante «el cliente».`),
    para(""),
    para("OBJETO", { bold: true }),
    para(
      `La ejecución de la obra ${facts.projectRef}, situada en ${facts.address}, según el presupuesto aceptado por el cliente, revisión R${String(facts.revisionNumber).padStart(2, "0")}${facts.acceptedOn ? `, aceptada el ${facts.acceptedOn}` : ""}.`,
    ),
    para(""),
    para("PRECIO", { bold: true }),
    para(`${money(facts.amountCents)} sin IVA. IVA aplicable: ${formatPercent(facts.vatRateBp, "es")}.`),
    para(""),
    para("HITOS DE PAGO", { bold: true }),
    ...facts.hitos.map((h) =>
      para(`${h.code} · ${h.name} · ${formatPercent(h.pctBp, "es")} · ${money(h.amountCents)} sin IVA`),
    ),
    para(""),
    para("CONDICIONES", { bold: true }),
    para("[Condiciones de la plantilla corporativa]"),
    para(""),
    para("FIRMAS", { bold: true }),
    para("Por la empresa:                                        Por el cliente:"),
    para(""),
    para(""),
    para("Fdo.: ______________________                    Fdo.: ______________________"),
  ].join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    "word/document.xml": strToU8(document),
  });
}

/** A .docx is a zip: its first bytes are "PK\x03\x04". */
async function isDocx(file: Blob) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

// ─── Reads ───────────────────────────────────────────────────────────────────

/** The obras with an accepted revision or a contract, each with its contract (if any); by code. */
export async function listContracts(ctx: Ctx): Promise<ContractList> {
  const [accepted, contracts] = await Promise.all([
    db
      .select({
        projectId: projects.id,
        projectRef: projects.ref,
        address: projects.address,
        revisionId: budgetRevisions.id,
        number: budgetRevisions.number,
        acceptedOn: budgetRevisions.acceptedOn,
      })
      .from(budgetRevisions)
      .innerJoin(projects, eq(projects.id, budgetRevisions.projectId))
      .where(
        and(
          eq(budgetRevisions.tenantId, ctx.tenantId),
          eq(budgetRevisions.status, "accepted"),
          projectsInTenant(ctx.tenantId),
        ),
      ),
    db
      .select({
        contract: salesContracts,
        revisionNumber: budgetRevisions.number,
        projectRef: projects.ref,
        address: projects.address,
      })
      .from(salesContracts)
      .innerJoin(budgetRevisions, eq(budgetRevisions.id, salesContracts.revisionId))
      .innerJoin(projects, eq(projects.id, salesContracts.projectId))
      .where(and(eq(salesContracts.tenantId, ctx.tenantId), projectsInTenant(ctx.tenantId)))
      .orderBy(desc(salesContracts.createdAt)),
  ]);
  const projectIds = [...new Set([...accepted.map((a) => a.projectId), ...contracts.map((c) => c.contract.projectId)])];
  // Every obra's client and contract price in a fixed number of reads, never one per obra.
  const [clientOf, summaries] = await Promise.all([
    projectClientNames(ctx.tenantId, projectIds),
    loadObraSummaries(
      ctx.tenantId,
      accepted.map((a) => a.projectId),
    ),
  ]);
  const priceOf = new Map([...summaries].map(([id, obra]) => [id, obra.progress.totalCents]));
  const items = projectIds.map((projectId) => {
    const now = accepted.find((a) => a.projectId === projectId);
    // The contract of the accepted revision; else the newest the obra has.
    // The contract of the accepted revision; none yet is «Pendiente de generar» even if an older revision has one.
    // An obra without an accepted revision any more shows its newest contract.
    const own = now
      ? contracts.find((c) => c.contract.projectId === projectId && c.contract.revisionId === now.revisionId)
      : contracts.find((c) => c.contract.projectId === projectId);
    const ref = (now ?? own)!;
    return {
      projectId,
      projectRef: ref.projectRef,
      address: ref.address,
      clientName: clientOf.get(projectId) ?? null,
      accepted: now
        ? {
            revisionId: now.revisionId,
            number: now.number,
            acceptedOn: now.acceptedOn,
            amountCents: priceOf.get(projectId) ?? 0,
          }
        : null,
      contract: own
        ? {
            id: own.contract.id,
            revisionNumber: own.revisionNumber,
            status: own.contract.status,
            amountCents: own.contract.amountCents,
            createdAt: own.contract.createdAt.toISOString(),
          }
        : null,
    };
  });
  return {
    items: items.sort((a, b) => a.projectRef.localeCompare(b.projectRef)),
  };
}

/** The tenant's contract, unless its obra was deleted. */
async function requireContract(ctx: Ctx, contractId: string, run: Tx | typeof db = db, lock = false) {
  const query = run
    .select({
      contract: salesContracts,
      revisionNumber: budgetRevisions.number,
    })
    .from(salesContracts)
    .innerJoin(budgetRevisions, eq(budgetRevisions.id, salesContracts.revisionId))
    .where(
      and(
        eq(salesContracts.id, contractId),
        eq(salesContracts.tenantId, ctx.tenantId),
        inLiveProject(salesContracts.projectId),
      ),
    );
  const [found] = lock ? await query.for("update", { of: salesContracts }) : await query;
  if (!found) fail("not_found");
  return found;
}

/** One contract: its files (newest first), the accepted revision's hitos, who confirmed the signatures. */
export async function getContract(ctx: Ctx, contractId: string): Promise<SalesContractDetail> {
  const { contract, revisionNumber } = await requireContract(ctx, contractId);
  const [project, identity, obra, rows, names] = await Promise.all([
    requireProject(ctx.tenantId, contract.projectId),
    projectIdentity(ctx.tenantId, contract.projectId),
    loadObra(ctx.tenantId, contract.projectId),
    db
      .select({ file: salesContractFiles, by: userName })
      .from(salesContractFiles)
      .leftJoin(users, eq(users.id, salesContractFiles.uploadedById))
      .where(and(eq(salesContractFiles.contractId, contractId), eq(salesContractFiles.tenantId, ctx.tenantId)))
      .orderBy(
        sql`case ${salesContractFiles.kind} when 'word' then 0 when 'signed' then 1 else 2 end`,
        desc(salesContractFiles.version),
      ),
    userNamesById(ctx.tenantId, [contract.signedCheckedById]),
  ]);
  const newest = new Map<SalesContractFileKind, number>();
  for (const { file } of rows) newest.set(file.kind, Math.max(newest.get(file.kind) ?? 0, file.version));
  return {
    id: contract.id,
    projectId: contract.projectId,
    projectRef: project.ref,
    address: identity.address ?? "",
    clientName: identity.client,
    revisionNumber,
    status: contract.status,
    amountCents: contract.amountCents,
    signedCheckedBy: contract.signedCheckedById ? (names.get(contract.signedCheckedById) ?? null) : null,
    signedCheckedAt: contract.signedCheckedAt?.toISOString() ?? null,
    createdAt: contract.createdAt.toISOString(),
    files: rows.map(({ file, by }) => ({
      id: file.id,
      kind: file.kind,
      version: file.version,
      // The newest Word and signed copy are in force, the older ones are history; each annex is a document of its own.
      current: file.kind === "annex" || file.version === newest.get(file.kind),
      filename: file.filename,
      sizeBytes: file.sizeBytes,
      note: file.note,
      uploadedBy: by,
      uploadedAt: file.createdAt.toISOString(),
    })),
    hitos: obra.hitos.map((h) => ({
      code: h.code,
      name: h.name,
      pctBp: h.pctBp,
      amountCents: h.amountCents,
    })),
  };
}

/** A file of the contract, to download. */
export async function openContractFile(ctx: Ctx, contractId: string, fileId: string): Promise<StoredFile> {
  await requireContract(ctx, contractId);
  const file = await db.query.salesContractFiles.findFirst({
    where: and(
      eq(salesContractFiles.id, fileId),
      eq(salesContractFiles.contractId, contractId),
      eq(salesContractFiles.tenantId, ctx.tenantId),
    ),
  });
  if (!file) fail("not_found");
  return openStoredFile({
    filename: file.filename,
    contentType: file.contentType,
    sizeBytes: file.sizeBytes,
    pathname: file.pathname,
  });
}

// ─── Writes ──────────────────────────────────────────────────────────────────

const contractFolder = (tenantId: string, projectId: string, contractId: string) =>
  `${projectFolder(tenantId, projectId)}contracts/${contractId}/`;

/** In `tx`: the file's row, its version one past the last of its kind. */
async function insertFile(
  tx: Tx,
  ctx: Ctx,
  contractId: string,
  file: {
    kind: SalesContractFileKind;
    filename: string;
    pathname: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
    note: string | null;
  },
) {
  // The contract's row is locked by the caller: two files of a kind at once can't take the same version.
  const [row] = await tx
    .select({
      next: sql<number>`coalesce(max(${salesContractFiles.version}), 0) + 1`.mapWith(Number),
    })
    .from(salesContractFiles)
    .where(and(eq(salesContractFiles.contractId, contractId), eq(salesContractFiles.kind, file.kind)));
  const version = row?.next ?? 1;
  await tx.insert(salesContractFiles).values({
    ...file,
    tenantId: ctx.tenantId,
    contractId,
    version,
    uploadedById: ctx.userId,
  });
  return version;
}

/**
 * «Generar contrato»: the obra's accepted revision must exist (`not_accepted`). Its contract is made with its first
 * Word; asked again for the same revision, it answers with the one there is. → { contractId }
 */
export async function generateContract(ctx: Ctx, projectId: string) {
  requireAdministration(ctx);
  const project = await requireProject(ctx.tenantId, projectId);
  const obra = await loadObra(ctx.tenantId, projectId);
  const revision = obra.revision;
  if (!revision || revision.status !== "accepted") fail("not_accepted");
  const existing = await db.query.salesContracts.findFirst({
    where: and(eq(salesContracts.revisionId, revision.id), eq(salesContracts.tenantId, ctx.tenantId)),
  });
  if (existing) return { contractId: existing.id };
  const [identity, tenant] = await Promise.all([
    projectIdentity(ctx.tenantId, projectId),
    db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, ctx.tenantId)),
  ]);
  const amountCents = obra.progress.totalCents;
  const bytes = contractDocx({
    company: tenant[0]?.name ?? "",
    client: identity.client ?? "[cliente]",
    projectRef: project.ref,
    address: identity.address ?? "",
    revisionNumber: revision.number,
    acceptedOn: revision.acceptedOn,
    amountCents,
    vatRateBp: obra.vatRateBp,
    hitos: obra.hitos.map((h) => ({
      code: h.code,
      name: h.name,
      pctBp: h.pctBp,
      amountCents: h.amountCents,
    })),
  });
  const body = new Blob([bytes as BlobPart], { type: DOCX_TYPE });
  const contractId: string = crypto.randomUUID();
  const pathname = `${contractFolder(ctx.tenantId, projectId, contractId)}${crypto.randomUUID()}.docx`;
  const filename = `Contrato ${project.ref} R${String(revision.number).padStart(2, "0")}.docx`;
  const hash = await sha256Hex(bytes);
  let result = { contractId };
  await storeFiles([{ pathname, body, contentType: DOCX_TYPE }], async () => {
    result = await db.transaction(async (tx) => {
      const [made] = await tx
        .insert(salesContracts)
        .values({
          id: contractId,
          tenantId: ctx.tenantId,
          projectId,
          revisionId: revision.id,
          amountCents,
          createdById: ctx.userId,
        })
        .onConflictDoNothing()
        .returning({ id: salesContracts.id });
      // Generated at the same time by someone else: theirs is the contract.
      if (!made) {
        const [theirs] = await tx
          .select({ id: salesContracts.id })
          .from(salesContracts)
          .where(eq(salesContracts.revisionId, revision.id));
        return { contractId: theirs!.id };
      }
      await insertFile(tx, ctx, contractId, {
        kind: "word",
        filename,
        pathname,
        contentType: DOCX_TYPE,
        sizeBytes: body.size,
        sha256: hash,
        note: null,
      });
      return { contractId };
    });
  });
  return result;
}

/**
 * Body (multipart): { kind: word (.docx) | signed (PDF) | annex (PDF), file, note? } → { version }: a new file of the
 * contract; nothing is ever replaced. A new signed copy of a contract already «Firmado» waits for its signatures to
 * be confirmed again. The same file sent again (the newest of its kind, or any annex, by SHA-256) with no other note
 * adds nothing and answers with the version kept.
 */
export async function addContractFile(ctx: Ctx, contractId: string, input: Record<string, unknown>) {
  requireAdministration(ctx);
  const { contract } = await requireContract(ctx, contractId);
  const { kind, file, note } = parse(contractFileSchema, input);
  if (!(file instanceof Blob) || file.size === 0) fail("missing_file");
  if (file.size > MAX_DOCUMENT_BYTES) fail("file_too_large");
  // The signed copy and annexes are PDFs (`requirePdf`'s checks); a Word version is a .docx.
  const word = kind === "word";
  if (!(word ? await isDocx(file) : await isPdf(file))) fail("invalid_file_type");
  const contentType = word ? DOCX_TYPE : "application/pdf";
  const extension = word ? "docx" : "pdf";
  const pathname = `${contractFolder(ctx.tenantId, contract.projectId, contractId)}${crypto.randomUUID()}.${extension}`;
  const filename = uploadedName(file, `contrato.${extension}`);
  const hash = await sha256Hex(file);
  let version = 0;
  await storeFiles([{ pathname, body: file, contentType }], async () => {
    const duplicate = await db.transaction(async (tx) => {
      await requireContract(ctx, contractId, tx, true);
      // The same file sent again (a double click, a resend) is the one already kept: the newest Word or signed copy,
      // or any annex (each annex is a document of its own).
      const [same] = await tx
        .select({ version: salesContractFiles.version, sha256: salesContractFiles.sha256, note: salesContractFiles.note })
        .from(salesContractFiles)
        .where(
          and(
            eq(salesContractFiles.contractId, contractId),
            eq(salesContractFiles.kind, kind),
            kind === "annex" ? eq(salesContractFiles.sha256, hash) : undefined,
          ),
        )
        .orderBy(desc(salesContractFiles.version))
        .limit(1);
      // With another note it is a deliberate new version, kept.
      if (same?.sha256 === hash && (!note || note === same.note)) {
        version = same.version;
        return true;
      }
      version = await insertFile(tx, ctx, contractId, {
        kind,
        filename,
        pathname,
        contentType,
        sizeBytes: file.size,
        sha256: hash,
        note,
      });
      if (kind === "signed") {
        await tx
          .update(salesContracts)
          .set({
            status: "pending_signature",
            signedCheckedById: null,
            signedCheckedAt: null,
          })
          .where(eq(salesContracts.id, contractId));
      }
      return false;
    });
    if (duplicate) return new UnusedFiles([pathname]);
  });
  return { version };
}

/**
 * Body: { companySigned: true, clientSigned: true }: Administración has checked both signatures on the signed copy,
 * which must be there (`missing_file`). The contract becomes «Firmado», and every hito invoiced at signing (H0) not
 * invoiced yet goes on Ventas' list to invoice. → { contractId }
 */
export async function confirmSigned(ctx: Ctx, contractId: string, input: Record<string, unknown>) {
  requireAdministration(ctx);
  parse(contractSignedSchema, input);
  // The hitos invoiced at signing, priced and named before the transaction (as the hito list reads them).
  const { contract: found } = await requireContract(ctx, contractId);
  // Confirmed already (a double click, a resend): nothing to do, nothing to read.
  if (found.status === "signed") return { contractId };
  const [obra, names] = await Promise.all([
    loadObra(ctx.tenantId, found.projectId),
    projectClientNames(ctx.tenantId, [found.projectId]),
  ]);
  await db.transaction(async (tx) => {
    const { contract } = await requireContract(ctx, contractId, tx, true);
    if (contract.status === "signed") return;
    const [signed] = await tx
      .select({ id: salesContractFiles.id })
      .from(salesContractFiles)
      .where(and(eq(salesContractFiles.contractId, contractId), eq(salesContractFiles.kind, "signed")))
      .limit(1);
    if (!signed) fail("missing_file");
    await tx
      .update(salesContracts)
      .set({
        status: "signed",
        signedCheckedById: ctx.userId,
        signedCheckedAt: new Date(),
      })
      .where(eq(salesContracts.id, contractId));
    // H0 («Señal de reserva», billed at signing) goes on Ventas' list to invoice.
    await requestSigningInvoices(tx, ctx, contract.projectId, obra, names.get(contract.projectId) ?? null);
  });
  // The hitos put on the list show as reached in the app.
  await markChanged(ctx.tenantId, found.projectId, ["obra"]);
  return { contractId };
}
