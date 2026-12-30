import { issueRef, orderLabel, warrantyRef } from "./contract";
import { todayInSpain } from "./obra-calc";
import { withoutDeleted, type FileRecords } from "./project-export-data";
import { zipName } from "./zip-stream";

// ─── Where each file goes in a project's download ─────────────────────────────
// Pure: from the project's records to the list of its files, each with a path a
// person can find it by, split into the downloads (parts) that carry them. The
// names are in Spanish, as every document of the company is. Same records, same
// list: each part is asked for on its own and must agree with the others.
// ─────────────────────────────────────────────────────────────────────────────

export const FOLDERS = {
  documents: "01 Documentos",
  photos: "02 Fotos",
  budget: "03 Presupuesto",
  sales: "04 Ventas",
  purchases: "05 Compras",
  issues: "06 Incidencias",
  subcontractors: "07 Subcontratas",
  warranty: "08 Garantía",
} as const;
const OLDER = "versiones anteriores";
const DELETED = "Eliminados";

/** A file of the project: its path in the ZIP, where it is stored and the row it belongs to. */
export type ExportFile = { path: string; pathname: string; sizeBytes: number; table: keyof FileRecords; id: string; deleted: boolean };

type Found = Omit<ExportFile, "path" | "sizeBytes" | "deleted"> & { folders: (string | null)[]; name: string; sizeBytes: number | null; at: Date };

/** The stored file's extension (".pdf"): what it really is, whatever its name said. */
const extensionOf = (pathname: string) => /\.[a-z0-9]{1,5}$/i.exec(pathname)?.[0].toLowerCase() ?? "";
/** An uploaded file's name without its extension. */
const stem = (filename: string) => filename.replace(/\.[a-z0-9]{1,5}$/i, "");
export const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));

/** A name cut to `max` characters, so that what follows it in a folder's name (a CIF, a subject) is never what gets cut. */
const short = (name: string, max: number) => [...name].slice(0, max).join("").trim();

/** Whether a version is the newest of its record (`key`). */
function newest<T extends { version: number }>(rows: T[], key: (row: T) => string) {
  const top = new Map<string, number>();
  for (const row of rows) top.set(key(row), Math.max(top.get(key(row)) ?? 0, row.version));
  return (row: T) => top.get(key(row)) === row.version;
}

function findFiles(r: FileRecords): Found[] {
  const found: Found[] = [];
  type Row = { id: string; createdAt: Date; pathname: string; sizeBytes: number | null };
  const add = (table: keyof FileRecords, { id, createdAt, pathname, sizeBytes }: Row, folders: (string | null)[], name: string) =>
    found.push({ folders, name, pathname, sizeBytes, table, id, at: createdAt });

  const revisions = byId(r.budgetRevisions);
  for (const d of r.projectDocuments) {
    const revision = d.budgetRevisionId ? revisions.get(d.budgetRevisionId) : undefined;
    const folders = d.budgetInput
      ? [FOLDERS.budget, "Documentos de partida"]
      : d.budgetPdf
        ? [FOLDERS.budget, revision ? `Rev. ${revision.number}` : null]
        : [FOLDERS.documents];
    add("projectDocuments", d, folders, d.title);
  }
  for (const p of r.projectPhotos) {
    const name = [p.takenOn ?? todayInSpain(p.createdAt), p.caption].filter(Boolean).join(" ");
    add("projectPhotos", p, [FOLDERS.photos], name);
  }

  // Ventas: each hito's acta and invoice, the ones they replaced (its history names them) and the collections' proofs.
  const hitos = byId(r.obraHitos);
  const hitoFolder = (id: string) => {
    const hito = hitos.get(id)!;
    return `${hito.code} ${hito.name}`;
  };
  for (const h of r.obraHitos) {
    const files = [
      { name: `Acta ${h.actaSignedOn ?? ""}`, pathname: h.actaPathname, sizeBytes: h.actaSizeBytes },
      { name: `Factura ${h.invoiceNumber ?? h.invoicedOn ?? ""}`, pathname: h.invoicePathname, sizeBytes: h.invoiceSizeBytes },
    ];
    for (const { name, pathname, sizeBytes } of files) {
      if (pathname) add("obraHitos", { ...h, pathname, sizeBytes }, [FOLDERS.sales, hitoFolder(h.id)], name);
    }
  }
  const events = r.obraHitoEvents.filter((e) => /^(acta|invoice)_(uploaded|removed)$/.test(e.action));
  // What an event names first, then what it replaced (uploaded before there was a history: only `previous` knows it).
  for (const facts of [(e: (typeof events)[number]) => e.detail, (e: (typeof events)[number]) => e.detail.previous as Record<string, unknown> | null | undefined]) {
    for (const e of events) {
      const { pathname, sizeBytes, date, number } = facts(e) ?? {};
      if (typeof pathname !== "string") continue;
      const name = `${e.action.startsWith("acta") ? "Acta" : "Factura"} ${number ?? date ?? ""}`;
      const size = typeof sizeBytes === "number" ? sizeBytes : null;
      add("obraHitoEvents", { ...e, pathname, sizeBytes: size }, [FOLDERS.sales, hitoFolder(e.hitoId), OLDER], name);
    }
  }
  for (const p of r.obraHitoPayments) {
    if (!p.proofPathname) continue;
    const name = `Cobro ${p.paidOn}${p.cancelledAt ? " (anulado)" : ""}`;
    add("obraHitoPayments", { ...p, pathname: p.proofPathname, sizeBytes: p.proofSizeBytes }, [FOLDERS.sales, hitoFolder(p.hitoId)], name);
  }
  for (const f of r.customerFiles) {
    add("customerFiles", f, [FOLDERS.sales, "Cliente"], stem(f.filename));
  }
  const currentWord = newest(r.salesContractFiles, (f) => `${f.contractId} ${f.kind}`);
  for (const f of r.salesContractFiles) {
    const older = f.kind !== "annex" && !currentWord(f);
    add("salesContractFiles", f, [FOLDERS.sales, "Contrato", older ? OLDER : null], `${stem(f.filename)} v${f.version}`);
  }

  // Compras: a folder per order, with its documents, invoices and payments; and the offers asked for.
  const companies = byId(r.subcontractors);
  const orders = byId(r.purchaseOrders);
  const orderFolder = (id: string) => {
    const order = orders.get(id)!;
    return `${orderLabel(order.number)} ${companies.get(order.subcontractorId)?.legalName ?? ""}`;
  };
  const orderDocuments = byId(r.purchaseOrderDocuments);
  const currentDocument = newest(r.purchaseOrderDocumentVersions, (v) => v.documentId);
  for (const v of r.purchaseOrderDocumentVersions) {
    const document = orderDocuments.get(v.documentId)!;
    const folders = [FOLDERS.purchases, orderFolder(document.orderId), "Documentos", currentDocument(v) ? null : OLDER];
    add("purchaseOrderDocumentVersions", v, folders, `${document.title} v${v.version}`);
  }
  // The single PDF of orders from before they had several; most were copied into a first document (told by the pathname).
  for (const o of r.purchaseOrders) {
    if (!o.filePathname) continue;
    add("purchaseOrders", { ...o, pathname: o.filePathname, sizeBytes: o.fileSizeBytes }, [FOLDERS.purchases, orderFolder(o.id), "Documentos"], stem(o.fileName ?? "Pedido"));
  }
  const invoices = byId(r.purchaseInvoices);
  const currentInvoice = newest(r.purchaseInvoiceFiles, (f) => f.invoiceId);
  for (const f of r.purchaseInvoiceFiles) {
    const invoice = invoices.get(f.invoiceId)!;
    const folders = [FOLDERS.purchases, orderFolder(invoice.orderId), "Facturas", currentInvoice(f) ? null : OLDER];
    const name = `${invoice.issuedOn} ${invoice.kind === "credit_note" ? "Abono" : "Factura"} ${invoice.number}${currentInvoice(f) ? "" : ` v${f.version}`}`;
    add("purchaseInvoiceFiles", f, folders, name);
  }
  for (const p of r.purchasePayments) {
    if (!p.filePathname) continue;
    const invoice = invoices.get(p.invoiceId)!;
    add("purchasePayments", { ...p, pathname: p.filePathname, sizeBytes: p.fileSizeBytes }, [FOLDERS.purchases, orderFolder(invoice.orderId), "Pagos"], `${p.paidOn} Pago ${invoice.number}`);
  }
  const quotes = byId(r.supplierQuotes);
  const offers = byId(r.supplierOffers);
  for (const f of r.supplierQuoteFiles) {
    const quote = quotes.get(f.quoteId)!;
    const offer = f.offerId ? offers.get(f.offerId) : undefined;
    const folders = [FOLDERS.purchases, "Ofertas", `${quote.requestedOn} ${short(companies.get(quote.subcontractorId)?.legalName ?? "", 20)} ${quote.subject}`, offer ? `Oferta ${offer.code}` : "Solicitud"];
    add("supplierQuoteFiles", f, folders, stem(f.filename));
  }

  const issues = byId(r.obraIssues);
  for (const f of r.obraIssueFiles) {
    add("obraIssueFiles", f, [FOLDERS.issues, issueRef(issues.get(f.issueId)!)], stem(f.filename));
  }

  const workers = byId(r.subcontractorWorkers);
  const papers = byId(r.subcontractorDocuments);
  const currentPaper = newest(r.subcontractorDocumentVersions, (v) => v.documentId);
  for (const v of r.subcontractorDocumentVersions) {
    const paper = papers.get(v.documentId)!;
    const company = companies.get(paper.subcontractorId)!;
    const worker = paper.workerId ? workers.get(paper.workerId) : undefined;
    // The CIF and the DNI keep namesakes apart.
    const whose = worker ? ["Trabajadores", `${short(`${worker.surnames}, ${worker.firstName}`, 40)} (${worker.idDocument})`] : [paper.projectId ? "Obra" : "Empresa"];
    const folders = [FOLDERS.subcontractors, `${short(company.legalName, 40)} (${company.taxId})`, ...whose, currentPaper(v) ? null : OLDER];
    add("subcontractorDocumentVersions", v, folders, `${paper.requirementId} v${v.version}`);
  }

  const claims = byId(r.warrantyClaims);
  for (const p of r.warrantyClaimPhotos) {
    add("warrantyClaimPhotos", p, [FOLDERS.warranty, warrantyRef(claims.get(p.claimId)!.number)], "Foto");
  }
  return found;
}

/** Each stored file once (the first row found to name it), under a path no other file has, in path order. */
function place(found: Found[], deleted: boolean, skip: Set<string>): ExportFile[] {
  const stored = new Map<string, Found>();
  for (const file of found) if (!skip.has(file.pathname) && !stored.has(file.pathname)) stored.set(file.pathname, file);
  const files = [...stored.values()]
    .map((file) => {
      // Short enough for Windows, which stops at 260 characters in all.
      const folders = [deleted ? DELETED : null, ...file.folders].filter((f): f is string => !!f).map((f) => zipName(f, { max: 60 }));
      return { file, folder: folders.join("/"), name: zipName(file.name, { max: 80 }), extension: extensionOf(file.pathname) };
    })
    .sort((a, b) => compare(a.folder, b.folder) || compare(a.name, b.name) || a.file.at.getTime() - b.file.at.getTime() || compare(a.file.pathname, b.file.pathname));
  const taken = new Set<string>();
  return files.map(({ file, folder, name, extension }) => {
    // Windows and macOS don't tell capitals apart.
    let path = `${folder}/${name}${extension}`;
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${folder}/${name} (${n})${extension}`;
    taken.add(path.toLowerCase());
    return { path, pathname: file.pathname, sizeBytes: file.sizeBytes ?? 0, table: file.table, id: file.id, deleted };
  });
}

/** By code units: the same order wherever it runs. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The project's files; with `includeDeleted`, those of deleted records too, apart under "Eliminados". */
export function planFiles(records: FileRecords, { includeDeleted = false } = {}): ExportFile[] {
  const live = place(findFiles(withoutDeleted(records)), false, new Set());
  if (!includeDeleted) return live;
  return [...live, ...place(findFiles(records), true, new Set(live.map((f) => f.pathname)))];
}

/**
 * A part's files add up to about this much at most: a download must end within
 * the five minutes the platform gives it, which 500 MB do at 14 Mbit/s.
 */
const MAX_PART_BYTES = 500 * 1024 * 1024;
/** Each file is a request to the store, however small. */
const MAX_PART_FILES = 3_000;

/** The files in the parts that carry them, in order: always one at least, and a file bigger than a part alone in its own. */
export function splitParts(files: ExportFile[], { maxBytes = MAX_PART_BYTES, maxFiles = MAX_PART_FILES } = {}): ExportFile[][] {
  const parts: ExportFile[][] = [[]];
  let bytes = 0;
  for (const file of files) {
    const current = parts.at(-1)!;
    if (current.length > 0 && (bytes + file.sizeBytes > maxBytes || current.length >= maxFiles)) {
      parts.push([file]);
      bytes = file.sizeBytes;
    } else {
      current.push(file);
      bytes += file.sizeBytes;
    }
  }
  return parts;
}

export const totalBytes = (files: { sizeBytes: number }[]) => files.reduce((sum, f) => sum + f.sizeBytes, 0);
