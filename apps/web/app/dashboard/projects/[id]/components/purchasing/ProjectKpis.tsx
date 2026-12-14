"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Clock } from "lucide-react";
import type { ProjectPurchaseFigures, PurchaseInvoiceListItem } from "@repo/core/contract";
import { cn } from "@/lib/utils";
import { touchLink } from "../../../../components/touch";
import { useVatLabel } from "../../../../components/vat-basis";
import Kpi from "../obra/Kpi";
import { deviationTone } from "../construction/format";
import { usePurchaseFormat } from "./format";
import { INVOICES_HREF, invoiceHref } from "./links";

// Presentational: what the project's Compras tab shows above its list, the obra's purchasing at a glance.

/** Contracted against the budget's cost, the deviation and what the suppliers invoiced. */
export function ProjectFigures({ summary }: { summary: ProjectPurchaseFigures["summary"] }) {
  const t = useTranslations("purchasing.lines.kpis");
  const f = usePurchaseFormat();
  const vat = useVatLabel();
  const pct = (part: number, whole: number) => (whole ? (part * 100) / whole : 0);
  return (
    <section aria-label={t("label")} className="grid grid-cols-2 gap-3.5 lg:grid-cols-3">
      <Kpi
        label={vat(t("contracted"), "excl")}
        value={f.money(summary.contractedCents)}
        pct={pct(summary.contractedCents, summary.costCents)}
        barTone="brand"
        hints={[
          t("contractedHint", {
            pct: f.ratio(summary.contractedCents, summary.costCents),
            cost: f.money(summary.costCents),
            left: f.money(summary.toContractCents),
          }),
        ]}
      />
      <DeviationKpi summary={summary} />
      <Kpi
        label={vat(t("invoiced"), "excl")}
        value={f.money(summary.invoicedCents)}
        pct={pct(summary.invoicedCents, summary.contractedCents)}
        barTone="brand"
        className="max-lg:col-span-2"
        hints={[
          t("invoicedHint", { pct: f.ratio(summary.invoicedCents, summary.contractedCents), count: summary.invoices }),
          ...(summary.creditNotes > 0 ? [t("creditNotes", { count: summary.creditNotes })] : []),
        ]}
      />
    </section>
  );
}

/** The deviation over the closed lines (contracted − cost: an overrun is positive), or why there is none yet. */
function DeviationKpi({ summary }: { summary: ProjectPurchaseFigures["summary"] }) {
  const t = useTranslations("purchasing.kpis");
  const f = usePurchaseFormat();
  const vat = useVatLabel();
  const { deviationCents, deviationBp, closedLines } = summary;
  return (
    <Kpi
        label={vat(t("deviation"), "excl")}
        value={
          <span className={deviationTone(deviationCents)}>
            {deviationCents === null ? "—" : f.signedMoney(deviationCents)}
          </span>
        }
        hints={[
          deviationCents === null || deviationBp === null
            ? t("noneClosed")
            : t(deviationCents > 0 ? "overrunHint" : "savingHint", { pct: f.share(Math.abs(deviationBp)), count: closedLines }),
        ]}
      />
  );
}

/** The obra's invoices past due or due within a week: Administration pays them. */
export function DueBanner({
  invoices,
}: {
  invoices: PurchaseInvoiceListItem[];
}) {
  const t = useTranslations("purchasing.lines.due");
  const f = usePurchaseFormat();
  if (invoices.length === 0) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-start gap-3 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3.5 text-sm text-warn"
    >
      <Clock aria-hidden className="mt-0.5 size-5 flex-none" />
      <div className="min-w-0 flex-[1_1_320px]">
        <b>{t("title", { count: invoices.length })}</b>{" "}
        {invoices.map((invoice, index) => (
          <span key={invoice.id}>
            {index > 0 && "; "}
            <Link href={invoiceHref(invoice.id)} className="underline">
              {t("item", {
                number: invoice.number,
                supplier: invoice.supplierName,
                amount: f.money(Math.max(0, invoice.outstandingCents)),
              })}
            </Link>{" "}
            {invoice.dueOn &&
              t(invoice.state === "overdue" ? "overdue" : "dueOn", {
                date: f.date(invoice.dueOn),
              })}
          </span>
        ))}
        . {t("byAdmin")}
      </div>
      <Link
        href={INVOICES_HREF}
        className={cn("font-semibold whitespace-nowrap underline", touchLink)}
      >
        {t("link")}
      </Link>
    </div>
  );
}
