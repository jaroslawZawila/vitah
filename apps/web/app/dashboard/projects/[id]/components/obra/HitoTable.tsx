"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { HitoSalesChoice, Hito } from "@repo/core/contract";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useObraFormat } from "./format";
import { codeChip, columns, muted, table, textLink } from "./classes";
import { SalesStateControl } from "./SalesState";
import { stretchedLink, touchLink } from "../../../../components/touch";
import { useVatLabel } from "../../../../components/vat-basis";

/** A small outlined tag in the chapters column. */
const TAG = "inline-flex items-center gap-1.5 rounded-full border bg-card px-2 py-0.5 text-xs whitespace-nowrap";

const COLUMNS = "44px minmax(200px, 1fr) 48px 120px 210px minmax(120px, 0.6fr) 120px 120px";

/** What the views need besides the hitos: their links, and the técnico's selector (omitted: read only). */
export type HitoViewProps = {
  hitos: Hito[];
  totalCents: number;
  hitoHref: (hito: Hito) => string;
  /** The invoice's PDF, while it has one. */
  invoiceHref: (hito: Hito) => string;
  onSalesState?: (hito: Hito, state: HitoSalesChoice) => void;
  pending?: boolean;
};

/** When a hito went on the list, was paid or falls due, or how ready it is. */
function useHitoNotes() {
  const t = useTranslations("obra.payments");
  const f = useObraFormat();
  return (hito: Hito) => {
    if (hito.paidOn) return t("paidOn", { date: f.date(hito.paidOn) });
    if (hito.dueOn) return t("due", { date: f.date(hito.dueOn) });
    if (hito.salesState === "requested" && hito.invoiceRequestedAt) return t("requested", { date: f.date(hito.invoiceRequestedAt) });
    if (hito.readyPct > 0) return t("ready", { pct: hito.readyPct });
    return null;
  };
}

/** The hito's chapters with how far each is, and its checks: what is still missing. */
function HitoTags({ hito }: { hito: Hito }) {
  const t = useTranslations("obra.payments");
  const done = hito.checks.filter((c) => c.done).length;
  return (
    <>
      {hito.chapters.map((chapter) => (
        <span key={chapter.code} className={TAG}>
          <span className="font-mono font-semibold text-brand-ink">{chapter.code}</span>
          <span className="text-muted-foreground">{chapter.progressPct} %</span>
        </span>
      ))}
      {hito.checks.length > 0 && <span className={TAG}>{t("checks", { done, total: hito.checks.length })}</span>}
    </>
  );
}

/** The invoice's number (or "PDF"), linked to its PDF; "—" without one. */
function InvoiceLink({ hito, href }: { hito: Hito; href: string }) {
  const t = useTranslations("obra.payments");
  if (!hito.invoicedOn) return <span className="text-muted-foreground">—</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cn(textLink, touchLink, "num")}>
      {hito.invoiceNumber ?? t("invoicePdf")}
    </a>
  );
}

/** Presentational: the payment plan H0–H9 on the Ventas tab, each hito with its state, invoice and collection (from 768px). */
export default function HitoTable({ hitos, totalCents, hitoHref, invoiceHref, onSalesState, pending }: HitoViewProps) {
  const t = useTranslations("obra.payments");
  const f = useObraFormat();
  const note = useHitoNotes();
  const vat = useVatLabel();
  const sum = (pick: (h: Hito) => number) => hitos.reduce((total, h) => total + pick(h), 0);

  return (
    <div role="table" aria-label={t("title")} className={table.root} style={columns(COLUMNS)}>
      <div role="row" className={table.head}>
        <span role="columnheader">{t("hito")}</span>
        <span role="columnheader">{t("name")}</span>
        <span role="columnheader" className={table.right}>{t("pct")}</span>
        <span role="columnheader" className={table.right}>{t("amount")}</span>
        <span role="columnheader">{t("state")}</span>
        <span role="columnheader">{t("invoice")}</span>
        <span role="columnheader" className={table.right}>{vat(t("collectedColumn"))}</span>
        <span role="columnheader" className={table.right}>{vat(t("balance"))}</span>
      </div>
      {hitos.map((hito) => (
        <div role="row" key={hito.id} className={table.row}>
          <span role="cell" className={codeChip}>{hito.code}</span>
          <span role="cell" className={cn(table.name, "flex flex-col gap-1")}>
            <Link href={hitoHref(hito)} className={cn(table.nameLink, touchLink, "w-fit")}>
              {hito.name}
            </Link>
            <span className={muted}>{hito.billingMoment}</span>
            {(hito.chapters.length > 0 || hito.checks.length > 0) && (
              <span className="flex flex-wrap gap-1.5">
                <HitoTags hito={hito} />
              </span>
            )}
          </span>
          <span role="cell" className={`num text-muted-foreground ${table.right}`}>{f.share(hito.pctBp)}</span>
          <span role="cell" className={`num ${table.right}`}>{f.money(hito.amountCents)}</span>
          <span role="cell" className="flex flex-col items-start gap-1">
            <SalesStateControl
              hito={hito}
              pending={pending}
              onChange={onSalesState && ((state) => onSalesState(hito, state))}
            />
            {note(hito) && <span className={muted}>{note(hito)}</span>}
          </span>
          <span role="cell">
            <InvoiceLink hito={hito} href={invoiceHref(hito)} />
          </span>
          <span role="cell" className={`num ${table.right}`}>{f.money(hito.collectedCents)}</span>
          <span role="cell" className={`num ${table.right} ${hito.balanceCents > 0 && hito.invoicedOn ? "text-warn" : ""}`}>
            {f.money(hito.balanceCents)}
          </span>
        </div>
      ))}
      <div role="row" className={table.total}>
        <span role="cell" />
        <span role="cell">{t("total")}</span>
        <span role="cell" className={table.right}>{f.share(sum((h) => h.pctBp))}</span>
        <span role="cell" className={`num ${table.right}`}>{f.money(totalCents)}</span>
        <span role="cell" />
        <span role="cell" />
        <span role="cell" className={`num ${table.right}`}>{f.money(sum((h) => h.collectedCents))}</span>
        <span role="cell" className={`num ${table.right}`}>{f.money(sum((h) => h.balanceCents))}</span>
      </div>
    </div>
  );
}

/**
 * Presentational, below 768px: a card per hito: its name (the link), its state (the técnico's selector), share and
 * amount, its invoice, what it collected and still owes (with VAT), what is still missing (its chapters' progress
 * and its checks) and when it was paid or falls due; then the plan's total.
 */
export function HitoCards({
  hitos,
  totalCents,
  hitoHref,
  invoiceHref,
  onSalesState,
  pending,
  className,
}: HitoViewProps & { className?: string }) {
  const t = useTranslations("obra.payments");
  const f = useObraFormat();
  const note = useHitoNotes();
  const vat = useVatLabel();
  return (
    <div className={cn("flex flex-col gap-2.5", className)}>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0" aria-label={t("title")}>
        {hitos.map((hito) => (
          <li key={hito.id} className={cn(cardVariants(), "relative gap-2.5")}>
            <div className="flex items-start gap-2.5">
              <span className={codeChip}>{hito.code}</span>
              {/* With the selector on the card, only the name is the link (the selector stays reachable). */}
              <Link
                href={hitoHref(hito)}
                className={cn("min-w-0 flex-1 leading-snug font-semibold", onSalesState ? touchLink : stretchedLink)}
              >
                {hito.name}
              </Link>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className={cn(muted, "min-w-0")}>{hito.billingMoment}</span>
              <span className="flex-none text-right">
                <span className="num font-semibold">{f.money(hito.amountCents)}</span>
                <span className="num ml-2 text-muted-foreground">{f.share(hito.pctBp)}</span>
              </span>
            </div>
            <div className="relative z-10 flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <SalesStateControl hito={hito} pending={pending} onChange={onSalesState && ((state) => onSalesState(hito, state))} />
              {note(hito) && <span className={muted}>{note(hito)}</span>}
            </div>
            {(hito.invoicedOn || hito.collectedCents > 0) && (
              <dl className="relative z-10 m-0 grid grid-cols-3 gap-2 text-sm">
                <div className="flex flex-col">
                  <dt className={muted}>{t("invoice")}</dt>
                  <dd className="m-0">
                    <InvoiceLink hito={hito} href={invoiceHref(hito)} />
                  </dd>
                </div>
                <div className="flex flex-col">
                  <dt className={muted}>{vat(t("collectedColumn"))}</dt>
                  <dd className="num m-0">{f.money(hito.collectedCents)}</dd>
                </div>
                <div className="flex flex-col">
                  <dt className={muted}>{vat(t("balance"))}</dt>
                  <dd className="num m-0">{f.money(hito.balanceCents)}</dd>
                </div>
              </dl>
            )}
            {(hito.chapters.length > 0 || hito.checks.length > 0) && (
              <div className="flex flex-wrap gap-1.5">
                <HitoTags hito={hito} />
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className={cn(cardVariants(), "flex-row items-baseline justify-between gap-3 py-3 font-semibold")}>
        <span>{t("total")}</span>
        <span className="text-right">
          <span className="num">{f.money(totalCents)}</span>
          <span className="num ml-2 text-muted-foreground">{f.share(hitos.reduce((sum, h) => sum + h.pctBp, 0))}</span>
        </span>
      </div>
    </div>
  );
}
