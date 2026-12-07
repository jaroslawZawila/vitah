import {
  and,
  asc,
  db,
  desc,
  eq,
  inArray,
  isNull,
  paymentRemittanceLines,
  paymentRemittances,
  purchaseInvoices,
  purchaseOrders,
  projects,
  sql,
  subcontractors,
  supplierBankAccounts,
} from "@repo/db";
import { canAdminister, requireAdministration, requirePurchaseClerk, type Ctx } from "./context";
import {
  maskIban,
  remittanceLabel,
  type RemittableInvoice,
  type RemittanceDetail,
  type RemittanceForm,
  type RemittanceList,
  type SupplierBankAccounts,
} from "./contract";
import { idempotent, type Once } from "./idempotency";
import { parse } from "./inputs/fields";
import { isUniqueViolation } from "./pg-errors";
import {
  bankAccountSchema,
  invoiceApprovalSchema,
  newRemittanceSchema,
  transferResultSchema,
  verifyAccountSchema,
} from "./inputs/remittances";
import { todayInSpain } from "./obra-calc";
import { fail, userNamesById } from "./obra-data";
import { inLiveOrder, projectNotDeleted } from "./project-client";
import { openStoredFile, sha256Hex, storeFiles, type StoredFile } from "./project-files";
import { buildInvoices, loadInvoices } from "./purchase-invoice-data";
import { createPayment, settledInvoices } from "./purchase-invoices";
import { logEvent } from "./purchasing";

// ─── Bank accounts, invoice approval and SEPA remittances ────────────────────
// Compras › Facturas y pagos, for Administración (and admins and managers):
//   - A supplier's bank account is entered, then verified by a person by another channel; only a verified current
//     account goes into a remittance. A change is a new account: the one before is superseded, never edited.
//   - An invoice is reviewed apart from its payment (Pendiente de revisión · Aprobada · Con incidencia); only an
//     approved one goes into a remittance.
//   - A remittance is the SEPA transfer file (pain.001.001.03) of approved invoices of any obra, each for what it owes
//     now. Preparing it pays nothing: each transfer is confirmed afterwards, once the bank executed it (that records
//     the invoice's payment, once only) or rejected it. An invoice is in one pending transfer at most.
// Every staff member reads; IBANs are whole only for who manages payments.
// ─────────────────────────────────────────────────────────────────────────────

// ─── Bank accounts ───────────────────────────────────────────────────────────

/** The tenant's company, as a supplier whose bank account is kept. */
async function requireSupplierCompany(ctx: Ctx, subcontractorId: string) {
  const [row] = await db
    .select({ id: subcontractors.id, name: subcontractors.legalName })
    .from(subcontractors)
    .where(and(eq(subcontractors.id, subcontractorId), eq(subcontractors.tenantId, ctx.tenantId)));
  if (!row) fail("not_found");
  return row;
}

/** A supplier's accounts: the current one first, then those it replaced. */
export async function listBankAccounts(ctx: Ctx, subcontractorId: string): Promise<SupplierBankAccounts> {
  await requireSupplierCompany(ctx, subcontractorId);
  const rows = await db
    .select()
    .from(supplierBankAccounts)
    .where(
      and(eq(supplierBankAccounts.subcontractorId, subcontractorId), eq(supplierBankAccounts.tenantId, ctx.tenantId)),
    )
    .orderBy(sql`${supplierBankAccounts.supersededAt} is not null`, desc(supplierBankAccounts.createdAt));
  const names = await userNamesById(
    ctx.tenantId,
    rows.flatMap((r) => [r.createdById, r.verifiedById]),
  );
  const whole = canAdminister(ctx.role);
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  return {
    accounts: rows.map((r) => ({
      id: r.id,
      iban: whole ? r.iban : maskIban(r.iban),
      holder: r.holder,
      createdBy: nameOf(r.createdById),
      createdAt: r.createdAt.toISOString(),
      verifiedBy: nameOf(r.verifiedById),
      verifiedAt: r.verifiedAt?.toISOString() ?? null,
      verificationNote: r.verificationNote,
      supersededAt: r.supersededAt?.toISOString() ?? null,
    })),
  };
}

/**
 * Body: { iban, holder }: the supplier's new account, unverified; the current one is superseded. The same IBAN and
 * holder as the current one (a double click, a resend) change nothing and answer with it. → { accountId }
 */
export async function setBankAccount(ctx: Ctx, subcontractorId: string, input: Record<string, unknown>) {
  requireAdministration(ctx);
  await requireSupplierCompany(ctx, subcontractorId);
  const { iban, holder } = parse(bankAccountSchema, input);
  return db.transaction(async (tx) => {
    // One change at a time per supplier, even its first account: the one sent second then sees the first's.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`bank_account:${subcontractorId}`}))`);
    const [current] = await tx
      .select({ id: supplierBankAccounts.id, iban: supplierBankAccounts.iban, holder: supplierBankAccounts.holder })
      .from(supplierBankAccounts)
      .where(and(eq(supplierBankAccounts.subcontractorId, subcontractorId), isNull(supplierBankAccounts.supersededAt)));
    if (current?.iban === iban && current.holder === holder) return { accountId: current.id };
    await tx
      .update(supplierBankAccounts)
      .set({ supersededAt: new Date() })
      .where(and(eq(supplierBankAccounts.subcontractorId, subcontractorId), isNull(supplierBankAccounts.supersededAt)));
    const [row] = await tx
      .insert(supplierBankAccounts)
      .values({
        tenantId: ctx.tenantId,
        subcontractorId,
        iban,
        holder,
        createdById: ctx.userId,
      })
      .returning({ id: supplierBankAccounts.id });
    return { accountId: row!.id };
  });
}

/** Body: { note }: how the current account was verified. Only the current one, once. → { accountId } */
export async function verifyBankAccount(ctx: Ctx, accountId: string, input: Record<string, unknown>) {
  requireAdministration(ctx);
  const [account] = await db
    .select({ id: supplierBankAccounts.id })
    .from(supplierBankAccounts)
    .where(and(eq(supplierBankAccounts.id, accountId), eq(supplierBankAccounts.tenantId, ctx.tenantId)));
  if (!account) fail("not_found");
  const { note } = parse(verifyAccountSchema, input);
  const [updated] = await db
    .update(supplierBankAccounts)
    .set({
      verifiedAt: new Date(),
      verifiedById: ctx.userId,
      verificationNote: note,
    })
    .where(
      and(
        eq(supplierBankAccounts.id, accountId),
        eq(supplierBankAccounts.tenantId, ctx.tenantId),
        isNull(supplierBankAccounts.supersededAt),
        isNull(supplierBankAccounts.verifiedAt),
      ),
    )
    .returning({ id: supplierBankAccounts.id });
  if (!updated) fail("invalid_state");
  return { accountId };
}

// ─── Invoice approval ────────────────────────────────────────────────────────

/**
 * Body: { decision: approve | incident | reopen, note? (required for an incident) }: the review of a supplier's
 * invoice (not a credit note), apart from its payment; logged on its order, once: the same review again logs nothing.
 * → { invoiceId, approvalStatus }
 */
export async function reviewInvoice(ctx: Ctx, invoiceId: string, input: Record<string, unknown>) {
  requirePurchaseClerk(ctx);
  const approvalStatus = await db.transaction(async (tx) => {
    const [invoice] = await tx
      .select({ invoice: purchaseInvoices })
      .from(purchaseInvoices)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseInvoices.orderId))
      .innerJoin(projects, eq(projects.id, purchaseOrders.projectId))
      .where(
        and(
          eq(purchaseInvoices.id, invoiceId),
          eq(purchaseInvoices.tenantId, ctx.tenantId),
          isNull(purchaseInvoices.deletedAt),
          projectNotDeleted(),
        ),
      )
      .for("update", { of: purchaseInvoices });
    if (!invoice) fail("not_found");
    if (invoice.invoice.kind !== "invoice") fail("invalid_state");
    const { decision, note } = parse(invoiceApprovalSchema, input);
    if (decision === "incident" && !note) fail("missing_fields");
    const approvalStatus =
      decision === "approve" ? "approved" : decision === "incident" ? "incident" : "pending_review";
    // The same review sent again (a double click, a resend) is the one recorded: nothing changes nor is logged.
    if (approvalStatus === invoice.invoice.approvalStatus && (note ?? null) === invoice.invoice.approvalNote) {
      return approvalStatus;
    }
    // An approval can't be taken back while the invoice waits in a remittance: resolve its transfer first.
    if (approvalStatus !== "approved") {
      const [waiting] = await tx
        .select({ id: paymentRemittanceLines.id })
        .from(paymentRemittanceLines)
        .where(and(eq(paymentRemittanceLines.invoiceId, invoiceId), eq(paymentRemittanceLines.status, "pending")))
        .limit(1);
      if (waiting) fail("in_remittance");
    }
    await tx
      .update(purchaseInvoices)
      .set({
        approvalStatus,
        // A review without a note clears the one before (an approval never keeps an incident's note).
        approvalNote: note ?? null,
        approvedById: approvalStatus === "pending_review" ? null : ctx.userId,
        approvedAt: approvalStatus === "pending_review" ? null : new Date(),
      })
      .where(eq(purchaseInvoices.id, invoiceId));
    await logEvent(
      tx,
      ctx,
      invoice.invoice.orderId,
      "invoice_reviewed",
      {
        invoiceId,
        number: invoice.invoice.number,
        from: invoice.invoice.approvalStatus,
        to: approvalStatus,
      },
      note,
    );
    return approvalStatus;
  });
  return { invoiceId, approvalStatus };
}

// ─── Remittances ─────────────────────────────────────────────────────────────

/** The current account of each supplier among `ids`. */
async function currentAccounts(tenantId: string, ids: string[]) {
  if (ids.length === 0) return new Map<string, typeof supplierBankAccounts.$inferSelect>();
  const rows = await db
    .select()
    .from(supplierBankAccounts)
    .where(
      and(
        eq(supplierBankAccounts.tenantId, tenantId),
        inArray(supplierBankAccounts.subcontractorId, ids),
        isNull(supplierBankAccounts.supersededAt),
      ),
    );
  return new Map(rows.map((r) => [r.subcontractorId, r]));
}

/** The invoices (not credit notes) still owing something, with whether each can go in a remittance. */
/** `whole`: the IBANs unmasked (the file needs them); else as the caller may see them. */
async function remittable(
  ctx: Ctx,
  invoiceIds?: string[],
  whole = canAdminister(ctx.role),
): Promise<RemittableInvoice[]> {
  const today = todayInSpain();
  // Only the invoices still owing something, found in the database (`settledInvoices`, the lists' own rule).
  const owingRows = await db.execute<{ id: string }>(
    sql`select st.id from (${settledInvoices(ctx.tenantId, {}, today)}) st where st.kind = 'invoice' and st.outstanding > 0`,
  );
  const owingIds = owingRows.map((r) => r.id).filter((id) => !invoiceIds || invoiceIds.includes(id));
  const loaded =
    owingIds.length === 0
      ? []
      : await loadInvoices(
          ctx.tenantId,
          and(eq(purchaseInvoices.kind, "invoice"), inArray(purchaseInvoices.id, owingIds)),
          {
            lines: false,
          },
        );
  // A credit note settles against its invoice: load those of these invoices too, or what is owed would ignore them.
  const ids = loaded.map((l) => l.invoice.id);
  const credits =
    ids.length === 0
      ? []
      : await loadInvoices(
          ctx.tenantId,
          and(eq(purchaseInvoices.kind, "credit_note"), inArray(purchaseInvoices.rectifiesId, ids)),
          {
            lines: false,
          },
        );
  const { items } = buildInvoices([...loaded, ...credits], today);
  const owing = loaded.map((l) => items.get(l.invoice.id)!).filter((i) => i.outstandingCents > 0);
  const [accounts, pending] = await Promise.all([
    currentAccounts(ctx.tenantId, [...new Set(owing.map((i) => i.subcontractorId))]),
    owing.length === 0
      ? []
      : db
          .select({ invoiceId: paymentRemittanceLines.invoiceId })
          .from(paymentRemittanceLines)
          .where(
            and(
              eq(paymentRemittanceLines.tenantId, ctx.tenantId),
              eq(paymentRemittanceLines.status, "pending"),
              inArray(
                paymentRemittanceLines.invoiceId,
                owing.map((i) => i.id),
              ),
            ),
          ),
  ]);
  const inRemittance = new Set(pending.map((p) => p.invoiceId));
  return owing
    .map((item): RemittableInvoice => {
      const account = accounts.get(item.subcontractorId) ?? null;
      const blocked =
        item.approvalStatus !== "approved"
          ? "not_approved"
          : !account
            ? "no_account"
            : !account.verifiedAt
              ? "account_unverified"
              : inRemittance.has(item.id)
                ? "in_remittance"
                : null;
      return {
        invoiceId: item.id,
        number: item.number,
        supplierName: item.supplierName,
        subcontractorId: item.subcontractorId,
        projectRef: item.projectRef,
        dueOn: item.dueOn,
        owedCents: item.outstandingCents,
        approvalStatus: item.approvalStatus,
        blocked,
        account: account
          ? {
              id: account.id,
              iban: whole ? account.iban : maskIban(account.iban),
              holder: account.holder,
            }
          : null,
      };
    })
    .sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"));
}

/** What the remittance form offers: every invoice owing something, those that can go in first. */
export async function getRemittanceForm(ctx: Ctx): Promise<RemittanceForm> {
  return { invoices: await remittable(ctx), today: todayInSpain() };
}

const xmlText = (text: string, max: number) =>
  text
    // SEPA's character set: latin letters, digits and a few signs; anything else becomes a space.
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const euros = (cents: number) => (cents / 100).toFixed(2);

/** The SEPA credit transfer file (pain.001.001.03) for these transfers. */
export function remittanceXml(remittance: {
  messageId: string;
  createdAt: Date;
  requestedOn: string;
  debtorName: string;
  debtorIban: string;
  transfers: {
    endToEndId: string;
    amountCents: number;
    creditorName: string;
    iban: string;
    concept: string;
  }[];
}) {
  const total = remittance.transfers.reduce((sum, t) => sum + t.amountCents, 0);
  const tx = remittance.transfers
    .map(
      (t) =>
        `<CdtTrfTxInf><PmtId><EndToEndId>${xmlText(t.endToEndId, 35)}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${euros(t.amountCents)}</InstdAmt></Amt><Cdtr><Nm>${xmlText(t.creditorName, 70)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${t.iban}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${xmlText(t.concept, 140)}</Ustrd></RmtInf></CdtTrfTxInf>`,
    )
    .join("");
  const created = remittance.createdAt.toISOString().slice(0, 19);
  return `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"><CstmrCdtTrfInitn><GrpHdr><MsgId>${xmlText(remittance.messageId, 35)}</MsgId><CreDtTm>${created}</CreDtTm><NbOfTxs>${remittance.transfers.length}</NbOfTxs><CtrlSum>${euros(total)}</CtrlSum><InitgPty><Nm>${xmlText(remittance.debtorName, 70)}</Nm></InitgPty></GrpHdr><PmtInf><PmtInfId>${xmlText(remittance.messageId, 35)}</PmtInfId><PmtMtd>TRF</PmtMtd><NbOfTxs>${remittance.transfers.length}</NbOfTxs><CtrlSum>${euros(total)}</CtrlSum><PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf><ReqdExctnDt>${remittance.requestedOn}</ReqdExctnDt><Dbtr><Nm>${xmlText(remittance.debtorName, 70)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${remittance.debtorIban}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>${tx}</PmtInf></CstmrCdtTrfInitn></Document>`;
}

/**
 * Body: { invoiceIds, requestedOn, debtorName, debtorIban }: the remittance of those invoices, each for what it owes
 * now. Every one must be approved (`not_approved`), its supplier's current account verified (`no_account`,
 * `account_unverified`) and in no pending transfer (`in_remittance`): the first that isn't refuses it all. The
 * XML is stored with it. → { remittanceId, number }
 */
export async function createRemittance(ctx: Ctx, input: Record<string, unknown>) {
  requireAdministration(ctx);
  return idempotent<{ remittanceId: string; number: number }>(ctx, "purchase.remittance.create", {}, input, (once) =>
    makeRemittance(ctx, input, once),
  );
}

async function makeRemittance(
  ctx: Ctx,
  input: Record<string, unknown>,
  once: Once<{ remittanceId: string; number: number }>,
) {
  const { invoiceIds, requestedOn, debtorName, debtorIban } = parse(newRemittanceSchema, input);
  const wanted = [...new Set(invoiceIds)];
  const found = await remittable(ctx, wanted, true);
  if (found.length !== wanted.length) fail("invalid_state");
  for (const invoice of found) if (invoice.blocked) fail(invoice.blocked);
  const remittanceId = crypto.randomUUID();
  const createdAt = new Date();
  const lines = found.map((invoice) => ({
    id: crypto.randomUUID(),
    invoice,
    concept: `Fra. ${invoice.number} · ${invoice.projectRef}`,
  }));
  let result: { remittanceId: string; number: number } | undefined;
  for (let attempt = 0; attempt < 5 && !result; attempt++) {
    const [next] = await db
      .select({
        next: sql<number>`coalesce(max(${paymentRemittances.number}), 0) + 1`.mapWith(Number),
      })
      .from(paymentRemittances)
      .where(eq(paymentRemittances.tenantId, ctx.tenantId));
    const number = next?.next ?? 1;
    const label = remittanceLabel(number, createdAt.toISOString());
    const xml = new TextEncoder().encode(
      remittanceXml({
        messageId: label,
        createdAt,
        requestedOn,
        debtorName,
        debtorIban,
        transfers: lines.map((l, i) => ({
          // Unique in the file: invoice numbers are only unique per supplier (the number goes in the concept).
          endToEndId: `${label}-${String(i + 1).padStart(3, "0")}`,
          amountCents: l.invoice.owedCents,
          creditorName: l.invoice.account!.holder,
          iban: l.invoice.account!.iban,
          concept: l.concept,
        })),
      }),
    );
    const pathname = `tenants/${ctx.tenantId}/remittances/${remittanceId}-${number}.xml`;
    const hash = await sha256Hex(xml);
    try {
      await storeFiles(
        [
          {
            pathname,
            body: new Blob([xml as BlobPart], { type: "application/xml" }),
            contentType: "application/xml",
          },
        ],
        () =>
          db.transaction(async (tx) => {
            result = await once(tx, async () => {
              await tx.insert(paymentRemittances).values({
                id: remittanceId,
                tenantId: ctx.tenantId,
                number,
                requestedOn,
                debtorName,
                debtorIban,
                pathname,
                sizeBytes: xml.byteLength,
                sha256: hash,
                createdById: ctx.userId,
                createdAt,
              });
              await tx.insert(paymentRemittanceLines).values(
                lines.map((l) => ({
                  id: l.id,
                  tenantId: ctx.tenantId,
                  remittanceId,
                  invoiceId: l.invoice.invoiceId,
                  bankAccountId: l.invoice.account!.id,
                  creditorName: l.invoice.account!.holder,
                  iban: l.invoice.account!.iban,
                  amountCents: l.invoice.owedCents,
                  concept: l.concept,
                })),
              );
              return { remittanceId, number };
            });
          }),
      );
    } catch (error) {
      // Another remittance took the number meanwhile: try the next. An invoice taken meanwhile: refuse.
      if (isUniqueViolation(error, "payment_remittances_tenant_number_unique")) continue;
      if (isUniqueViolation(error, "payment_remittance_lines_pending_invoice_unique")) fail("in_remittance");
      throw error;
    }
  }
  if (!result) throw new Error("Could not number the remittance");
  return result;
}

/** The tenant's remittances, newest first, with their totals. */
export async function listRemittances(ctx: Ctx): Promise<RemittanceList> {
  const [remittances, totals] = await Promise.all([
    db
      .select()
      .from(paymentRemittances)
      .where(eq(paymentRemittances.tenantId, ctx.tenantId))
      .orderBy(desc(paymentRemittances.number)),
    // Each remittance's transfers summed in one grouped read.
    db
      .select({
        remittanceId: paymentRemittanceLines.remittanceId,
        amountCents: sql<number>`coalesce(sum(${paymentRemittanceLines.amountCents}), 0)::bigint`.mapWith(Number),
        lines: sql<number>`count(*)::int`.mapWith(Number),
        pending: sql<number>`(count(*) filter (where ${paymentRemittanceLines.status} = 'pending'))::int`.mapWith(
          Number,
        ),
      })
      .from(paymentRemittanceLines)
      .where(eq(paymentRemittanceLines.tenantId, ctx.tenantId))
      .groupBy(paymentRemittanceLines.remittanceId),
  ]);
  const totalsOf = new Map(totals.map((t) => [t.remittanceId, t]));
  const rows = remittances.map((remittance) => {
    const t = totalsOf.get(remittance.id);
    return { remittance, amountCents: t?.amountCents ?? 0, lines: t?.lines ?? 0, pending: t?.pending ?? 0 };
  });
  const names = await userNamesById(
    ctx.tenantId,
    rows.map((r) => r.remittance.createdById),
  );
  return {
    remittances: rows.map(({ remittance: r, amountCents, lines, pending }) => ({
      id: r.id,
      number: r.number,
      label: remittanceLabel(r.number, r.createdAt.toISOString()),
      requestedOn: r.requestedOn,
      createdAt: r.createdAt.toISOString(),
      createdBy: r.createdById ? (names.get(r.createdById) ?? null) : null,
      amountCents,
      lines,
      pending,
    })),
  };
}

async function requireRemittance(ctx: Ctx, remittanceId: string) {
  const remittance = await db.query.paymentRemittances.findFirst({
    where: and(eq(paymentRemittances.id, remittanceId), eq(paymentRemittances.tenantId, ctx.tenantId)),
  });
  if (!remittance) fail("not_found");
  return remittance;
}

/** One remittance with its transfers. */
export async function getRemittance(ctx: Ctx, remittanceId: string): Promise<RemittanceDetail> {
  const remittance = await requireRemittance(ctx, remittanceId);
  const lines = await db
    .select({ line: paymentRemittanceLines, number: purchaseInvoices.number })
    .from(paymentRemittanceLines)
    // soft-delete-ok(purchaseInvoices): a transfer keeps its invoice's number even if the invoice was deleted since.
    .innerJoin(purchaseInvoices, eq(purchaseInvoices.id, paymentRemittanceLines.invoiceId))
    .where(
      and(eq(paymentRemittanceLines.remittanceId, remittanceId), eq(paymentRemittanceLines.tenantId, ctx.tenantId)),
    )
    .orderBy(asc(paymentRemittanceLines.creditorName));
  const names = await userNamesById(ctx.tenantId, [remittance.createdById, ...lines.map((l) => l.line.resolvedById)]);
  const whole = canAdminister(ctx.role);
  const createdAt = remittance.createdAt.toISOString();
  return {
    id: remittance.id,
    number: remittance.number,
    label: remittanceLabel(remittance.number, createdAt),
    requestedOn: remittance.requestedOn,
    createdAt,
    createdBy: remittance.createdById ? (names.get(remittance.createdById) ?? null) : null,
    amountCents: lines.reduce((sum, l) => sum + l.line.amountCents, 0),
    lines: lines.length,
    pending: lines.filter((l) => l.line.status === "pending").length,
    debtorName: remittance.debtorName,
    debtorIban: whole ? remittance.debtorIban : maskIban(remittance.debtorIban),
    transfers: lines.map(({ line, number }) => ({
      id: line.id,
      invoiceId: line.invoiceId,
      invoiceNumber: number,
      creditorName: line.creditorName,
      iban: whole ? line.iban : maskIban(line.iban),
      amountCents: line.amountCents,
      concept: line.concept,
      status: line.status,
      paymentId: line.paymentId,
      resultNote: line.resultNote,
      resolvedBy: line.resolvedById ? (names.get(line.resolvedById) ?? null) : null,
      resolvedAt: line.resolvedAt?.toISOString() ?? null,
    })),
  };
}

/** The remittance's XML, to import in the bank. */
export async function openRemittanceFile(ctx: Ctx, remittanceId: string): Promise<StoredFile> {
  requireAdministration(ctx);
  const remittance = await requireRemittance(ctx, remittanceId);
  return openStoredFile({
    filename: `${remittanceLabel(remittance.number, remittance.createdAt.toISOString())}.xml`,
    contentType: "application/xml",
    sizeBytes: remittance.sizeBytes,
    pathname: remittance.pathname,
  });
}

/**
 * Body: { result: executed | rejected, paidOn?, amountCents? (the transfer's by default), note?, file? (the bank's
 * proof) }: what the bank did with one pending transfer. Executed records the invoice's payment (once only, however
 * often it is sent); rejected leaves the invoice owing. → { lineId, status }
 */
export async function resolveTransfer(ctx: Ctx, lineId: string, input: Record<string, unknown>) {
  requireAdministration(ctx);
  // The transfer locked for the whole resolution: two people confirming it at once resolve it once.
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ line: paymentRemittanceLines, remittance: paymentRemittances })
      .from(paymentRemittanceLines)
      .innerJoin(paymentRemittances, eq(paymentRemittances.id, paymentRemittanceLines.remittanceId))
      .where(and(eq(paymentRemittanceLines.id, lineId), eq(paymentRemittanceLines.tenantId, ctx.tenantId)))
      .for("update", { of: paymentRemittanceLines });
    if (!found) fail("not_found");
    const { line, remittance } = found;
    if (line.status !== "pending") fail("invalid_state");
    const { result, paidOn, amountCents, note, file } = parse(transferResultSchema, input);
    let paymentId: string | null = null;
    if (result === "executed") {
      const [invoice] = await tx
        .select({ approvalStatus: purchaseInvoices.approvalStatus })
        .from(purchaseInvoices)
        .where(
          and(
            eq(purchaseInvoices.id, line.invoiceId),
            isNull(purchaseInvoices.deletedAt),
            inLiveOrder(purchaseInvoices.orderId),
          ),
        );
      if (invoice?.approvalStatus !== "approved") fail("not_approved");
      // Keyed on the transfer: sent again after a failure, it is the same payment.
      ({ paymentId } = await createPayment(ctx, line.invoiceId, {
        amountCents: amountCents ?? line.amountCents,
        paidOn,
        method: "transfer",
        reference: remittanceLabel(remittance.number, remittance.createdAt.toISOString()),
        file: file ?? undefined,
        idempotencyKey: `remittance-${line.id}`,
      }));
    }
    await tx
      .update(paymentRemittanceLines)
      .set({ status: result, paymentId, resultNote: note, resolvedById: ctx.userId, resolvedAt: new Date() })
      .where(eq(paymentRemittanceLines.id, lineId));
    return { lineId, status: result };
  });
}
