"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRight, FileText } from "lucide-react";
import {
  orderLabel,
  type SupplierContractLine,
  type SupplierLineOrder,
  type SupplierObraContracts,
  type SupplierPaymentRef,
} from "@repo/core/contract";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { deviationTone } from "../../projects/[id]/components/construction/format";
import { Dash } from "../../projects/[id]/components/construction/SummaryTable";
import { usePurchaseFormat } from "../../projects/[id]/components/purchasing/format";
import { invoiceHref, orderDocumentUrl, orderHref, paymentFileUrl } from "../../projects/[id]/components/purchasing/links";
import { InvoiceStatePill, ProgressPill, PurchaseStatusPill } from "../../projects/[id]/components/purchasing/pills";
import { phoneFigures, phoneLabel } from "../../components/phone-table";
import { touchLink } from "../../components/touch";

// Presentational: a supplier's contracts by obra and budget line, each line
// folding open on its orders' milestones, invoices, proofs and documents. The
// container keeps which lines are open (in the URL).

/** The columns of a line's row from 1280px (narrower, beside the rail, it stacks like a card): fold, line, state, budgeted, contracted, deviation. */
const lineGrid = "xl:grid xl:grid-cols-[20px_minmax(0,1fr)_170px_130px_150px_170px] xl:items-center xl:gap-3";

/** The payments of some invoices: each a link to its proof when it has one ("Justificante · 12 nov 2026"). */
function Payments({ payments }: { payments: SupplierPaymentRef[] }) {
  const t = useTranslations("purchasing.suppliers.contracts");
  const f = usePurchaseFormat();
  if (payments.length === 0) return <Dash />;
  return (
    <span className="flex flex-col gap-0.5">
      {payments.map((payment) =>
        payment.hasProof ? (
          <a key={payment.id} href={paymentFileUrl(payment.id)} target="_blank" rel="noreferrer" className={touchLink}>
            {t("proofOn", { date: f.date(payment.paidOn) })}
          </a>
        ) : (
          <span key={payment.id}>{t("paidOn", { date: f.date(payment.paidOn) })}</span>
        ),
      )}
    </span>
  );
}

function InvoiceLinks({ invoices }: { invoices: { id: string; number: string }[] }) {
  if (invoices.length === 0) return <Dash />;
  return (
    <span className="flex flex-col gap-0.5">
      {invoices.map((invoice) => (
        <Link key={invoice.id} href={invoiceHref(invoice.id)} className={cn("num", touchLink)}>
          {invoice.number}
        </Link>
      ))}
    </span>
  );
}

/** One row of an order's schedule: a milestone with its invoices, or (without a schedule) an invoice. */
type ScheduleRow = {
  id: string;
  label: React.ReactNode;
  amountCents: number;
  state: React.ReactNode;
  /** A milestone's invoices; none for an invoice's own row. */
  invoices?: { id: string; number: string }[];
  invoiceIds: string[];
  note?: string | null;
};

/** An order's schedule: what is paid against (its milestones, else its invoices), with the proofs of payment. */
function ScheduleTable({ order, rows, label }: { order: SupplierLineOrder; rows: ScheduleRow[]; label: string }) {
  const t = useTranslations("purchasing.suppliers.contracts");
  const f = usePurchaseFormat();
  const withInvoices = rows.some((row) => row.invoices);
  return (
    <Table className={cn("min-w-[640px] max-md:min-w-0", phoneFigures.block)} aria-label={label}>
      <TableHeader className="max-md:hidden">
        <TableRow>
          <TableHead>{withInvoices ? t("milestone") : t("invoice")}</TableHead>
          <TableHead className="text-right">{t("amount")}</TableHead>
          <TableHead>{t("state")}</TableHead>
          {withInvoices && <TableHead>{t("invoice")}</TableHead>}
          <TableHead>{t("proof")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={phoneFigures.block}>
        {rows.map((row) => (
          <TableRow key={row.id} className={phoneFigures.row}>
            <TableCell className={cn("whitespace-normal max-md:col-span-2", phoneFigures.cell)}>{row.label}</TableCell>
            <TableCell className={cn("num text-right", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("amount")}</span>
              {f.amount(row.amountCents)}
            </TableCell>
            <TableCell className={phoneFigures.cell}>
              <span className={phoneLabel}>{t("state")}</span>
              {row.state}
            </TableCell>
            {withInvoices && (
              <TableCell className={phoneFigures.cell}>
                <span className={phoneLabel}>{t("invoice")}</span>
                <InvoiceLinks invoices={row.invoices ?? []} />
              </TableCell>
            )}
            <TableCell className={cn("whitespace-normal", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("proof")}</span>
              <Payments payments={order.payments.filter((payment) => row.invoiceIds.includes(payment.invoiceId))} />
              {row.note && <span className="block text-meta text-muted-foreground">{row.note}</span>}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** One order as a line shows it: its schedule (milestones, else invoices) and its documents. */
function OrderDetail({ order, projectId }: { order: SupplierLineOrder; projectId: string }) {
  const t = useTranslations("purchasing.suppliers.contracts");
  const f = usePurchaseFormat();
  const label = orderLabel(order.number);
  const milestones = order.milestones.length > 0;
  // Invoices no milestone holds (registered before the schedule was set) follow the milestones.
  const scheduled = new Set(order.milestones.flatMap((m) => m.invoices.map((invoice) => invoice.id)));
  const rows: ScheduleRow[] = [
    ...order.milestones.map((m, index) => ({
      id: m.id,
      label: (
        <span className="font-medium">
          {index + 1} · {m.concept}
        </span>
      ),
      amountCents: m.amountCents,
      state: <ProgressPill progress={m.progress} />,
      invoices: m.invoices,
      invoiceIds: m.invoices.map((invoice) => invoice.id),
      note: m.paidCents > 0 && m.outstandingCents > 0 ? t("partly", { paid: f.amount(m.paidCents), left: f.amount(m.outstandingCents) }) : null,
    })),
    ...order.invoices
      .filter((invoice) => !scheduled.has(invoice.id))
      .map((invoice) => ({
        id: invoice.id,
        label: (
          <span>
            <InvoiceLinks invoices={[invoice]} />
            <span className="text-meta text-muted-foreground"> · {f.date(invoice.issuedOn)}</span>
          </span>
        ),
        amountCents: invoice.baseCents,
        state: <InvoiceStatePill state={invoice.state} />,
        invoiceIds: [invoice.id],
      })),
  ];
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={orderHref(projectId, order.id)} className={cn("font-semibold text-brand-ink hover:text-primary", touchLink)}>
          <span className="num">{label}</span> · {order.description}
        </Link>
        <PurchaseStatusPill status={order.status} />
      </div>
      {!milestones && <p className="m-0 text-meta text-muted-foreground">{t("noMilestones")}</p>}
      {rows.length > 0 ? (
        <ScheduleTable order={order} rows={rows} label={t(milestones ? "milestonesOf" : "invoicesOf", { order: label })} />
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{t("noInvoices")}</p>
      )}
      {order.documents.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-muted-foreground">{t("documents")}</span>
          {order.documents.map((document) => (
            <a
              key={document.id}
              href={orderDocumentUrl(order.id, document.id, document.versionId ?? undefined)}
              target="_blank"
              rel="noreferrer"
              className={cn("inline-flex items-center gap-1", touchLink)}
            >
              <FileText aria-hidden className="size-4" />
              {document.title}
              {document.versions > 1 && <span className="text-muted-foreground"> ({t("version", { number: document.versions })})</span>}
            </a>
          ))}
        </div>
      )}
      {milestones && <p className="m-0 text-meta text-muted-foreground">{t("milestonesNote")}</p>}
    </div>
  );
}

/** What a line's row folds open on: its figures for this supplier, then each order. */
function LineDetail({ line, projectId }: { line: SupplierContractLine; projectId: string }) {
  const t = useTranslations("purchasing.suppliers.contracts");
  const f = usePurchaseFormat();
  const figures = [
    [t("invoiced"), line.invoicedCents],
    [t("paid"), line.paidCents],
    [t("outstanding"), line.outstandingCents],
    [t("toInvoice"), Math.max(0, line.contractedCents - line.invoicedCents)],
  ] as const;
  return (
    <div className="flex flex-col gap-4 bg-raise/60 px-[18px] py-4 xl:pl-[50px]">
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        {figures.map(([label, cents]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="eyebrow">{label}</dt>
            <dd className="num m-0 text-sm font-semibold">{f.money(cents)}</dd>
          </div>
        ))}
      </dl>
      {line.orders.map((order) => (
        <OrderDetail key={order.id} order={order} projectId={projectId} />
      ))}
    </div>
  );
}

/** A figure of a line's row: labelled on a phone, a right-aligned column from 768px. */
function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="num flex justify-between gap-3 xl:block xl:text-right">
      <span className="font-sans text-meta font-normal text-muted-foreground xl:hidden">{label}</span>
      {children}
    </span>
  );
}

function LineRow({
  line,
  projectId,
  open,
  onToggle,
}: {
  line: SupplierContractLine;
  projectId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("purchasing.suppliers.contracts");
  const kinds = useTranslations("purchasing.kind");
  const f = usePurchaseFormat();
  const name = line.code ? `${line.code} · ${line.description ?? ""}` : t("noLine");
  const detailId = `line-${line.lineageId}`;
  const orders = line.orders
    .map((order) => `${orderLabel(order.number)} · ${kinds(order.kind)} · ${t("milestones", { count: order.milestones.length })}`)
    .join(" — ");
  return (
    <li className="border-t first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-2 px-[18px] py-3 text-left text-sm hover:bg-raise max-xl:relative max-xl:pl-[46px]",
          lineGrid,
        )}
      >
        <ChevronRight
          aria-hidden
          className={cn("size-4 text-muted-foreground transition-transform max-xl:absolute max-xl:top-3.5 max-xl:left-[18px]", open && "rotate-90")}
        />
        <span className="min-w-0">
          <span className="block font-semibold [overflow-wrap:anywhere]">{name}</span>
          <span className="block text-meta text-muted-foreground">{orders}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <ProgressPill progress={line.progress} />
          {line.overdue && <InvoiceStatePill state="overdue" />}
        </span>
        <Figure label={t("cost")}>{line.costCents === null ? <Dash /> : f.amount(line.costCents)}</Figure>
        <Figure label={t("contracted")}>
          <span className="text-right">
            {f.amount(line.contractedCents)}
            {line.othersCents > 0 && (
              <span className="block font-sans text-meta text-muted-foreground">{t("others", { amount: f.amount(line.othersCents) })}</span>
            )}
          </span>
        </Figure>
        <Figure label={t("deviation")}>
          {line.deviationCents !== null ? (
            <span className={deviationTone(line.deviationCents)}>{f.signedAmount(line.deviationCents)}</span>
          ) : (
            <span className="font-sans text-meta text-muted-foreground">
              {line.uncontractedCents > 0 ? t("open", { amount: f.amount(line.uncontractedCents) }) : t("openNoCost")}
            </span>
          )}
        </Figure>
      </button>
      <div id={detailId} hidden={!open}>
        {open && <LineDetail line={line} projectId={projectId} />}
      </div>
    </li>
  );
}

/** Every obra's lines, the newest obra first; `open` the lines folded open (by lineage). */
export function SupplierContracts({
  contracts,
  open,
  onToggle,
}: {
  contracts: SupplierObraContracts[];
  open: string[];
  onToggle: (lineageId: string) => void;
}) {
  const t = useTranslations("purchasing.suppliers.contracts");
  if (contracts.length === 0) return <p className="m-0 px-[18px] py-6 text-center text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <div className="flex flex-col gap-4">
      {contracts.map((obra) => (
        <section key={obra.projectId} aria-label={t("table", { ref: obra.projectRef })} className="overflow-hidden rounded-xl border">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b bg-raise px-[18px] py-2.5">
            <h3 className="m-0 font-sans text-sm font-semibold">
              <span className="num">{obra.projectRef}</span> · {obra.projectAddress}
            </h3>
            {obra.clientName && <span className="text-meta text-muted-foreground">{t("client", { name: obra.clientName })}</span>}
          </div>
          <div
            aria-hidden
            className={cn("hidden px-[18px] py-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase", lineGrid)}
          >
            <span />
            <span>{t("line")}</span>
            <span>{t("state")}</span>
            <span className="text-right">{t("cost")}</span>
            <span className="text-right">{t("contracted")}</span>
            <span className="text-right">{t("deviation")}</span>
          </div>
          <ul className="m-0 list-none border-t p-0">
            {obra.lines.map((line) => (
              <LineRow
                key={line.lineageId}
                line={line}
                projectId={obra.projectId}
                open={open.includes(line.lineageId)}
                onToggle={() => onToggle(line.lineageId)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
