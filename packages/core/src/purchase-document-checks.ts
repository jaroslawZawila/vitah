import * as z from "zod/v4";
import {
  and,
  asc,
  db,
  eq,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  projects,
  purchaseDocumentChecks,
  purchaseInvoiceFiles,
  purchaseOrderAmendments,
  purchaseInvoices,
  purchaseOrderDocuments,
  purchaseOrderDocumentVersions,
  purchaseOrders,
  purchasePayments,
  sql,
  subcontractors,
  supplierOffers,
  supplierQuoteFiles,
  supplierQuotes,
} from "@repo/db";
import { aiLimitReached } from "./ai-limit";
import { ClaudeError, MODELS, structuredCall, type ContentBlock } from "./budget-ai/claude";
import { requireAdministration, requirePurchaseClerk, type Ctx } from "./context";
import { QUOTE_FILE_EXTENSIONS, type DocumentFinding } from "./contract";
import { emailText } from "./email-text";
import { logError } from "./log";
import { fail } from "./obra-data";
import { inLiveOrder, inLiveProject, projectNotDeleted } from "./project-client";
import { invoiceAmounts } from "./purchase-calc";
import { liveCheck, type CheckRow } from "./purchase-check-data";
import { readStoredBytes, sha256Hex } from "./project-files";
import { contractLines } from "./purchasing";
import { loadOffers } from "./supplier-quotes";

// ─── The AI's review of purchase documents ───────────────────────────────────
// Every PDF of Compras (an order document's version, an invoice's PDF, a
// payment's proof) and every PDF or e-mail of a quote request's folder (its
// own, or one of its offers') gets a check: the same file uploaded before (by
// its SHA-256), and Claude reading it against what its record says (an .eml as
// its extracted text; an Outlook .msg is not read: the duplicate check only).
// Warnings only: it never blocks, moves, deletes or changes a file or a
// record, nor a status or an amount, nor approving an offer. The portal runs the queue after each upload
// (`runPendingChecks`, after the response); staff may ask again or mark a
// check's warnings as seen. Within the tenant's monthly AI limit, each call
// logged in `ai_usage`.
// ─────────────────────────────────────────────────────────────────────────────

/** What Claude answers: the possible errors it sees (none when all agrees). */
const ANSWER = z.object({
  findings: z.array(
    z.object({
      kind: z.enum(["wrong_document", "other_project", "supplier_mismatch", "amount_mismatch", "date_mismatch", "number_mismatch", "unreadable", "inconsistency"]),
      detail_es: z.string(),
      detail_en: z.string(),
    }),
  ),
});

const SYSTEM = `Revisas documentos de compras de una constructora (pedidos, contratos, modificados, facturas de proveedores, justificantes de pago).
Recibes un PDF y los datos de su registro en la aplicación. Tu único papel es AVISAR de posibles errores; nunca decides ni cambias nada.
Señala solo lo que el documento contradiga claramente:
- wrong_document: no es el tipo de documento que dice el registro (p. ej. un presupuesto subido como factura).
- other_project: la obra o la dirección del documento es otra.
- supplier_mismatch: el proveedor (nombre o CIF/NIF) es otro.
- amount_mismatch: los importes (base, IVA, total, importe pagado) no coinciden.
- date_mismatch: las fechas no coinciden.
- number_mismatch: el número de factura, pedido o referencia no coincide.
- unreadable: no se puede leer (en blanco, borroso, sin contenido).
- inconsistency: otra incoherencia evidente dentro del documento o con el registro.
Si un dato no aparece en el documento, no es un error. No inventes. Si todo cuadra, devuelve una lista vacía.
Cada detalle, breve (una frase), en español (detail_es) y en inglés (detail_en), citando lo que pone el documento y lo que dice el registro.`;

const QUOTE_SYSTEM = `Revisas los archivos de las solicitudes de oferta de una constructora: lo que se pide a un proveedor y las ofertas (presupuestos) que este envía, en PDF o por correo electrónico.
Recibes un archivo (un PDF, o el texto de un correo) y los datos de su registro en la aplicación. Tu único papel es AVISAR de posibles errores; nunca decides ni cambias nada.
Señala solo lo que el archivo contradiga claramente:
- wrong_document: no es lo que dice el registro (p. ej. una factura o un documento sin relación con la solicitud, o una oferta de otra cosa que lo pedido).
- other_project: la obra o la dirección del archivo es otra.
- supplier_mismatch: el proveedor (nombre o CIF/NIF) es otro.
- amount_mismatch: el importe de la oferta sin IVA, o el de sus partidas, no coincide con el registrado (solo si el archivo es la oferta y trae importes).
- date_mismatch: las fechas no cuadran (p. ej. una oferta fechada antes de la solicitud o después de recibirla).
- number_mismatch: una referencia que dé el registro y el archivo contradiga (el código de oferta es interno: el proveedor no lo conoce).
- unreadable: no se puede leer (en blanco, borroso, sin contenido).
- inconsistency: otra incoherencia evidente dentro del archivo o con el registro.
Si un dato no aparece en el archivo, no es un error: una solicitud no lleva importes y un correo puede ser un mensaje breve. No inventes. Si todo cuadra, devuelve una lista vacía.
Cada detalle, breve (una frase), en español (detail_es) y en inglés (detail_en), citando lo que pone el archivo y lo que dice el registro.`;

const euros = (cents: number) => `${(cents / 100).toFixed(2)} €`;


/** What an order's check's record says about its file, for Claude to compare with. */
async function factsOf(check: CheckRow): Promise<{ projectId: string; text: string }> {
  const orderId = check.orderId;
  if (!orderId) fail("not_found");
  const [order] = await db
    .select({
      number: purchaseOrders.number,
      kind: purchaseOrders.kind,
      description: purchaseOrders.description,
      orderedOn: purchaseOrders.orderedOn,
      projectId: purchaseOrders.projectId,
      ref: projects.ref,
      address: projects.address,
      supplier: subcontractors.legalName,
      taxId: subcontractors.taxId,
      amountCents: sql<number>`(select coalesce(sum(amount_cents), 0) from purchase_order_lines where order_id = ${purchaseOrders.id})`.mapWith(Number),
    })
    .from(purchaseOrders)
    .innerJoin(projects, eq(projects.id, purchaseOrders.projectId))
    .innerJoin(subcontractors, eq(subcontractors.id, purchaseOrders.subcontractorId))
    // Nothing of a deleted obra is sent to Claude.
    .where(and(eq(purchaseOrders.id, orderId), projectNotDeleted()));
  if (!order) fail("not_found");
  // The order's amount is its last modificado's: the original contract and each modificado's PDF state their own.
  const amendments = await db
    .select()
    .from(purchaseOrderAmendments)
    .where(eq(purchaseOrderAmendments.orderId, orderId))
    .orderBy(asc(purchaseOrderAmendments.number));
  const originalCents = amendments[0]?.amountBeforeCents ?? order.amountCents;
  const lines = [
    `Obra: ${order.ref}, ${order.address}`,
    `Proveedor: ${order.supplier} (CIF/NIF ${order.taxId})`,
    `Pedido PED-${String(order.number).padStart(3, "0")} (${order.kind === "material" ? "material" : "subcontrato"}): ${order.description}; importe actual ${euros(order.amountCents)} sin IVA${order.orderedOn ? `; fecha ${order.orderedOn}` : ""}`,
    ...(amendments.length > 0
      ? [
          `Importe original del contrato: ${euros(originalCents)} sin IVA. Modificados: ${amendments
            .map((a) => `nº ${a.number} del ${a.signedOn}, de ${euros(a.amountBeforeCents)} a ${euros(a.amountAfterCents)} («${a.concept}»)`)
            .join("; ")}`,
        ]
      : []),
  ];
  if (check.documentVersionId) {
    const [doc] = await db
      .select({
        id: purchaseOrderDocuments.id,
        title: purchaseOrderDocuments.title,
        version: purchaseOrderDocumentVersions.version,
        note: purchaseOrderDocumentVersions.note,
      })
      .from(purchaseOrderDocumentVersions)
      .innerJoin(purchaseOrderDocuments, eq(purchaseOrderDocuments.id, purchaseOrderDocumentVersions.documentId))
      .where(and(eq(purchaseOrderDocumentVersions.id, check.documentVersionId), isNull(purchaseOrderDocuments.deletedAt)));
    lines.push(`Documento del pedido: «${doc?.title ?? check.label}», versión ${doc?.version ?? 1}${doc?.note ? ` (${doc.note})` : ""}`);
    const amendment = amendments.find((a) => doc && a.documentId === doc.id);
    if (amendment) {
      lines.push(`Este documento es el modificado nº ${amendment.number}: cambia el pedido de ${euros(amendment.amountBeforeCents)} a ${euros(amendment.amountAfterCents)}.`);
    }
  } else {
    const invoiceId = check.invoiceFileId
      ? (await db.select({ id: purchaseInvoiceFiles.invoiceId }).from(purchaseInvoiceFiles).where(eq(purchaseInvoiceFiles.id, check.invoiceFileId)))[0]?.id
      : (await db.select({ id: purchasePayments.invoiceId }).from(purchasePayments).where(and(eq(purchasePayments.id, check.paymentId!), isNull(purchasePayments.deletedAt))))[0]?.id;
    const invoice = invoiceId
      ? await db.query.purchaseInvoices.findFirst({ where: and(eq(purchaseInvoices.id, invoiceId), isNull(purchaseInvoices.deletedAt)) })
      : undefined;
    if (invoice) {
      const amounts = invoiceAmounts(invoice);
      lines.push(
        `${invoice.kind === "credit_note" ? "Abono" : "Factura"} ${invoice.number} del ${invoice.issuedOn}${invoice.dueOn ? `, vence el ${invoice.dueOn}` : ""}: base ${euros(amounts.baseCents)}, IVA ${invoice.vatKind} ${euros(amounts.vatCents)}, IRPF ${euros(amounts.irpfCents)}, total ${euros(amounts.totalCents)}`,
      );
    }
    if (check.paymentId) {
      const [payment] = await db.select().from(purchasePayments).where(and(eq(purchasePayments.id, check.paymentId), isNull(purchasePayments.deletedAt)));
      if (payment) {
        lines.push(`Justificante de un pago de ${euros(payment.amountCents)} el ${payment.paidOn} (${payment.method}${payment.reference ? `, referencia ${payment.reference}` : ""}) de esa factura`);
      }
    } else {
      lines.push("El PDF es la propia factura.");
    }
  }
  return { projectId: order.projectId, text: lines.join("\n") };
}

/** Other files of the tenant with the same content: the same PDF uploaded twice (a deleted record's file is no other file). */
async function duplicatesOf(check: CheckRow, sha256: string): Promise<DocumentFinding[]> {
  const rows = await db
    .select({
      label: purchaseDocumentChecks.label,
      orderId: purchaseDocumentChecks.orderId,
      projectId: purchaseOrders.projectId,
      // soft-delete-ok(purchasePayments): names the invoice of a check that `liveCheck` already keeps to live records.
      invoiceId: sql<string | null>`coalesce(
        (select invoice_id from purchase_invoice_files where id = ${purchaseDocumentChecks.invoiceFileId}),
        (select invoice_id from purchase_payments where id = ${purchaseDocumentChecks.paymentId}))`,
    })
    .from(purchaseDocumentChecks)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseDocumentChecks.orderId))
    .where(
      and(
        eq(purchaseDocumentChecks.tenantId, check.tenantId),
        eq(purchaseDocumentChecks.sha256, sha256),
        ne(purchaseDocumentChecks.id, check.id),
        liveCheck,
      ),
    );
  return rows.map((r) => ({ kind: "duplicate", detail: null, duplicate: { label: r.label, orderId: r.orderId!, projectId: r.projectId, invoiceId: r.invoiceId } }));
}

const pdfBlock = (bytes: Uint8Array): ContentBlock => ({
  type: "document",
  source: { type: "base64", media_type: "application/pdf", data: Buffer.from(bytes).toString("base64") },
});

// ─── Quote request files ─────────────────────────────────────────────────────

/** A quote check's file with its request, obra and supplier, in one read (a deleted obra's is left out). */
async function quoteOf(check: CheckRow) {
  const [row] = await db
    .select({
      file: supplierQuoteFiles,
      quote: supplierQuotes,
      ref: projects.ref,
      address: projects.address,
      supplier: subcontractors.legalName,
      taxId: subcontractors.taxId,
    })
    .from(supplierQuoteFiles)
    .innerJoin(supplierQuotes, eq(supplierQuotes.id, supplierQuoteFiles.quoteId))
    .innerJoin(projects, eq(projects.id, supplierQuotes.projectId))
    .innerJoin(subcontractors, eq(subcontractors.id, supplierQuotes.subcontractorId))
    .where(and(eq(supplierQuoteFiles.id, check.quoteFileId!), projectNotDeleted()));
  if (!row) fail("not_found");
  return row;
}

type QuoteRow = Awaited<ReturnType<typeof quoteOf>>;

/** What the request (and the offer the file came with, as the portal shows it) says, for Claude to compare with. */
async function quoteFactsOf({ file, quote, ...row }: QuoteRow): Promise<string> {
  const lines = [
    `Obra: ${row.ref}, ${row.address}`,
    `Proveedor: ${row.supplier} (CIF/NIF ${row.taxId})`,
    `Solicitud de oferta ${quote.subjectCode} · ${quote.subject} (${quote.kind === "material" ? "suministro de material" : "subcontrata"}), pedida el ${quote.requestedOn}${quote.notes ? `; notas: ${quote.notes}` : ""}`,
  ];
  const budget = file.offerId ? await contractLines(file.tenantId, quote.projectId).catch(() => undefined) : undefined;
  const [offer] = file.offerId ? await loadOffers(file.tenantId, eq(supplierOffers.id, file.offerId), budget) : [];
  if (offer) {
    const split = offer.lines.map((l) => `${l.code ? `${l.code} ${l.description}` : `capítulo ${l.chapterCode}`}: ${euros(l.amountCents)}`);
    lines.push(
      `Oferta ${offer.code} recibida el ${offer.receivedOn}: importe ${euros(offer.amountCents)} sin IVA${split.length > 0 ? `, repartido así: ${split.join("; ")}` : ""}${offer.notes ? `; notas: ${offer.notes}` : ""}`,
      "Este archivo vino con esa oferta: es la oferta del proveedor o un correo sobre ella.",
    );
  } else {
    lines.push("Este archivo es de la propia solicitud: lo que se pidió al proveedor, o un correo de esa petición o de su respuesta.");
  }
  lines.push(`Archivo: ${file.filename} (${file.kind === "email" ? "correo electrónico" : "PDF"})`);
  return lines.join("\n");
}

/**
 * The same file (by the hash stored at upload) with another offer, or in another quote request when either is an
 * offer's: an offer registered twice, or under another supplier. The same request PDF sent to several suppliers is
 * how quotes are asked for, and a reply kept both in its request and with its offer is one e-mail, so neither is a
 * warning. Order and quote files are never compared: an offer's PDF kept again on the order its approval made is
 * that order's document.
 */
async function quoteDuplicatesOf({ file }: QuoteRow): Promise<DocumentFinding[]> {
  const rows = await db
    .select({ filename: supplierQuoteFiles.filename, code: supplierOffers.code, quoteId: supplierQuoteFiles.quoteId, projectId: supplierQuotes.projectId })
    .from(supplierQuoteFiles)
    .innerJoin(supplierQuotes, eq(supplierQuotes.id, supplierQuoteFiles.quoteId))
    .leftJoin(supplierOffers, eq(supplierOffers.id, supplierQuoteFiles.offerId))
    .where(
      and(
        eq(supplierQuoteFiles.tenantId, file.tenantId),
        eq(supplierQuoteFiles.sha256, file.sha256),
        ne(supplierQuoteFiles.id, file.id),
        file.offerId
          ? or(ne(supplierQuoteFiles.quoteId, file.quoteId), and(isNotNull(supplierQuoteFiles.offerId), ne(supplierQuoteFiles.offerId, file.offerId)))
          : and(ne(supplierQuoteFiles.quoteId, file.quoteId), isNotNull(supplierQuoteFiles.offerId)),
        inLiveProject(supplierQuotes.projectId),
      ),
    );
  return rows.map((r) => ({
    kind: "duplicate",
    detail: null,
    duplicate: { label: r.code ? `${r.code} · ${r.filename}` : r.filename, projectId: r.projectId, quoteId: r.quoteId },
  }));
}

/** An .eml as its text; null for what Claude doesn't read (an Outlook .msg, or an e-mail with nothing readable). */
function emailBlock(bytes: Uint8Array, file: QuoteRow["file"]): ContentBlock | null {
  const text = file.contentType === QUOTE_FILE_EXTENSIONS.eml!.contentType ? emailText(bytes) : null;
  return text ? { type: "text", text: `Correo electrónico (texto extraído de ${file.filename}):\n${text}` } : null;
}

// ─── The review ──────────────────────────────────────────────────────────────

/** How a check's file is reviewed: what it is the same file as, how Claude reads it, against what, and how. */
type Subject = {
  /** The file's hash when stored at upload (a quote file's); else it is worked out from its bytes. */
  sha256?: string;
  duplicates: (sha256: string) => Promise<DocumentFinding[]>;
  /** Null: Claude doesn't read it (`unsupported`). */
  read: (bytes: Uint8Array) => ContentBlock | null;
  facts: () => Promise<{ projectId: string; text: string }>;
  system: string;
  purpose: string;
};

async function reviewSubject(check: CheckRow): Promise<Subject> {
  if (!check.quoteFileId) {
    return { duplicates: (sha256) => duplicatesOf(check, sha256), read: pdfBlock, facts: () => factsOf(check), system: SYSTEM, purpose: "purchase.check" };
  }
  const quote = await quoteOf(check);
  return {
    sha256: quote.file.sha256,
    duplicates: () => quoteDuplicatesOf(quote),
    read: (bytes) => (quote.file.kind === "email" ? emailBlock(bytes, quote.file) : pdfBlock(bytes)),
    facts: async () => ({ projectId: quote.quote.projectId, text: await quoteFactsOf(quote) }),
    system: QUOTE_SYSTEM,
    purpose: "purchase.quote_check",
  };
}

/**
 * Reviews one claimed (`running`) check and stores what it found; `withAi`
 * false (past the monthly limit) finds duplicates only and leaves it
 * `skipped` (`ai_limit`), and so does a file Claude doesn't read
 * (`unsupported`, never asked again on its own). Never throws: whatever fails
 * leaves it `failed`, to ask again.
 */
async function review(ctx: Ctx, check: CheckRow, withAi: boolean) {
  const finish = (values: Partial<CheckRow>) =>
    db
      .update(purchaseDocumentChecks)
      .set({ checkedAt: new Date(), ...values })
      .where(eq(purchaseDocumentChecks.id, check.id));
  let duplicates: DocumentFinding[] = [];
  try {
    const subject = await reviewSubject(check);
    const bytes = await readStoredBytes(check.pathname);
    if (!bytes) return await finish({ status: "failed", reason: "missing_file" });
    const sha256 = subject.sha256 ?? (await sha256Hex(bytes));
    await db.update(purchaseDocumentChecks).set({ sha256 }).where(eq(purchaseDocumentChecks.id, check.id));
    duplicates = await subject.duplicates(sha256);
    const file = subject.read(bytes);
    if (!file) return await finish({ status: "skipped", reason: "unsupported", findings: duplicates });
    if (!withAi) return await finish({ status: "skipped", reason: "ai_limit", findings: duplicates });
    const facts = await subject.facts();
    const content: ContentBlock[] = [file, { type: "text", text: `Datos del registro:\n${facts.text}` }];
    const answer = await structuredCall(
      { model: MODELS.checker, system: subject.system, content, schema: ANSWER, maxTokens: 4_000, fallback: false },
      { tenantId: ctx.tenantId, userId: ctx.userId, projectId: facts.projectId, generationId: null, purpose: subject.purpose },
    );
    const findings: DocumentFinding[] = [
      ...duplicates,
      ...answer.findings.map((f) => ({ kind: f.kind, detail: { es: f.detail_es, en: f.detail_en } })),
    ];
    return await finish({ status: "done", findings, reason: null });
  } catch (error) {
    // A duplicate is still worth telling.
    const reason = error instanceof ClaudeError ? error.code : "error";
    if (!(error instanceof ClaudeError)) logError("purchase.check_failed", error, { checkId: check.id });
    return finish({ status: "failed", findings: duplicates, reason }).catch((cause: unknown) => logError("purchase.check_not_saved", cause, { checkId: check.id }));
  }
}

/**
 * Queues the files uploaded in the last day that have no check yet (an order
 * document's version, an invoice's PDF, a payment's proof, a quote request's
 * PDF or e-mail; not those of a deleted document, invoice, payment or obra).
 * The portal calls
 * it as an upload answers (so the page shows the review coming), then
 * `runPendingChecks` after the response.
 */
export async function queueNewChecks(ctx: Ctx) {
  const tenantId = ctx.tenantId;
  // Four independent inserts, each of its own files (one check per file: `on conflict do nothing`).
  await Promise.all([
    db.execute(sql`
    insert into purchase_document_checks (id, tenant_id, order_id, document_version_id, pathname, label)
    select gen_random_uuid()::text, v.tenant_id, d.order_id, v.id, v.pathname, d.title || ' · v' || v.version
    from purchase_order_document_versions v join purchase_order_documents d on d.id = v.document_id
    where v.tenant_id = ${tenantId} and v.created_at > now() - interval '1 day'
      and d.deleted_at is null and ${inLiveOrder(sql`d.order_id`)}
      and not exists (select 1 from purchase_document_checks c where c.document_version_id = v.id)
    on conflict do nothing`),
    db.execute(sql`
    insert into purchase_document_checks (id, tenant_id, order_id, invoice_file_id, pathname, label)
    select gen_random_uuid()::text, f.tenant_id, i.order_id, f.id, f.pathname, i.number || ' · v' || f.version
    from purchase_invoice_files f join purchase_invoices i on i.id = f.invoice_id
    where f.tenant_id = ${tenantId} and f.created_at > now() - interval '1 day'
      and i.deleted_at is null and ${inLiveOrder(sql`i.order_id`)}
      and not exists (select 1 from purchase_document_checks c where c.invoice_file_id = f.id)
    on conflict do nothing`),
    db.execute(sql`
    insert into purchase_document_checks (id, tenant_id, order_id, payment_id, pathname, label)
    select gen_random_uuid()::text, p.tenant_id, i.order_id, p.id, p.file_pathname, coalesce(p.file_name, i.number)
    from purchase_payments p join purchase_invoices i on i.id = p.invoice_id
    where p.tenant_id = ${tenantId} and p.file_pathname is not null and p.created_at > now() - interval '1 day'
      and p.deleted_at is null and i.deleted_at is null and ${inLiveOrder(sql`i.order_id`)}
      and not exists (select 1 from purchase_document_checks c where c.payment_id = p.id)
    on conflict do nothing`),
    // A quote request's files have no order; an offer's are labelled with its code.
    db.execute(sql`
    insert into purchase_document_checks (id, tenant_id, quote_file_id, pathname, label)
    select gen_random_uuid()::text, f.tenant_id, f.id, f.pathname, coalesce(o.code || ' · ', '') || f.filename
    from supplier_quote_files f join supplier_quotes q on q.id = f.quote_id left join supplier_offers o on o.id = f.offer_id
    where f.tenant_id = ${tenantId} and f.created_at > now() - interval '1 day'
      and ${inLiveProject(sql`q.project_id`)}
      and not exists (select 1 from purchase_document_checks c where c.quote_file_id = f.id)
    on conflict do nothing`),
  ]);
}

/** Takes the oldest pending check of the tenant (of a record not deleted), so two runs never review the same one. */
async function claim(tenantId: string): Promise<CheckRow | undefined> {
  const rows = await db.execute<{ id: string }>(sql`
    update purchase_document_checks set status = 'running', started_at = now()
    where id = (
      select id from purchase_document_checks
      where tenant_id = ${tenantId} and status = 'pending' and ${liveCheck}
      order by created_at limit 1 for update skip locked)
    returning id`);
  const id = rows[0]?.id;
  if (!id) return undefined;
  return db.query.purchaseDocumentChecks.findFirst({ where: eq(purchaseDocumentChecks.id, id) });
}

/** How long one run goes on claiming (a function's life is longer): what is left waits for the next run. */
const RUN_BUDGET_MS = 200_000;

/** A check left running this long was cut off (a crash, a timeout): it is taken again. */
const STALE = sql`now() - interval '15 minutes'`;

/**
 * Reviews everything of the tenant waiting for it, one by one, for a few
 * minutes at most. The monthly AI limit is looked at before each: past it,
 * only duplicates are looked for (`skipped`); once there is room again the
 * skipped ones are queued again. Checks cut off mid-run are taken again.
 * Run by the portal after an upload's response. → how many ran.
 */
export async function runPendingChecks(ctx: Ctx) {
  const started = Date.now();
  const limited = await aiLimitReached(ctx.tenantId);
  await db
    .update(purchaseDocumentChecks)
    .set({ status: "pending" })
    .where(
      and(
        eq(purchaseDocumentChecks.tenantId, ctx.tenantId),
        or(
          and(eq(purchaseDocumentChecks.status, "running"), lt(purchaseDocumentChecks.startedAt, STALE)),
          limited ? undefined : and(eq(purchaseDocumentChecks.status, "skipped"), eq(purchaseDocumentChecks.reason, "ai_limit")),
        ),
      ),
    );
  let ran = 0;
  while (Date.now() - started < RUN_BUDGET_MS) {
    const check = await claim(ctx.tenantId);
    if (!check) break;
    await review(ctx, check, ran === 0 ? !limited : !(await aiLimitReached(ctx.tenantId)));
    ran++;
  }
  return ran;
}

/**
 * The tenant's check of a record not deleted (`not_found` otherwise), for one who may act on it: whoever uploads
 * its kind of file. An order's, invoice's or payment's: those who keep purchases (`requirePurchaseClerk`); a quote
 * request's: Administración and admins (`requireAdministration`).
 */
async function requireCheck(ctx: Ctx, checkId: string) {
  requirePurchaseClerk(ctx);
  const [check] = await db
    .select()
    .from(purchaseDocumentChecks)
    .where(and(eq(purchaseDocumentChecks.id, checkId), eq(purchaseDocumentChecks.tenantId, ctx.tenantId), liveCheck));
  if (!check) fail("not_found");
  if (check.quoteFileId) requireAdministration(ctx);
  return check;
}

/**
 * Asks for a check's file to be reviewed again, after the response; one
 * still waiting just runs. Not while a review of it is under way (unless it
 * was cut off). → { checkId }
 */
export async function recheckDocument(ctx: Ctx, checkId: string) {
  const check = await requireCheck(ctx, checkId);
  const fresh = check.startedAt !== null && Date.now() - check.startedAt.getTime() < 15 * 60_000;
  if (check.status === "running" && fresh) fail("invalid_state");
  if (check.status === "pending") return { checkId };
  await db
    .update(purchaseDocumentChecks)
    .set({ status: "pending", findings: [], reason: null, sha256: null, checkedAt: null, dismissedAt: null, dismissedById: null })
    .where(eq(purchaseDocumentChecks.id, checkId));
  return { checkId };
}

/**
 * Marks a check's warnings as seen once it is settled (reviewed, failed, or a file Claude doesn't read): they stay,
 * folded away. One skipped for the AI limit is still to be reviewed. → { checkId }
 */
export async function dismissCheck(ctx: Ctx, checkId: string) {
  const check = await requireCheck(ctx, checkId);
  const settled = check.status === "done" || check.status === "failed" || (check.status === "skipped" && check.reason === "unsupported");
  if (!settled) fail("invalid_state");
  await db
    .update(purchaseDocumentChecks)
    .set({ dismissedAt: new Date(), dismissedById: ctx.userId })
    .where(eq(purchaseDocumentChecks.id, checkId));
  return { checkId };
}
