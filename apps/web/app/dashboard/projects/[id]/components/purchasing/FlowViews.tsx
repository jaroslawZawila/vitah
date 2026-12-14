"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { orderLabel, type PurchaseFlowRow } from "@repo/core/contract";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { stretchedLink, touchLink } from "../../../../components/touch";
import { useVatLabel } from "../../../../components/vat-basis";
import { Dash } from "../construction/SummaryTable";
import { usePurchaseFormat } from "./format";
import { offersViewHref, orderHref, purchasesHref, quoteHref } from "./links";
import { FlowStagePill } from "./pills";

// Presentational: Compras' one list (CV-02), each purchase at its stage, as a
// table from 768 px and as cards below. The container filters and pages.

/** What the row opens: the request's page, or the order's. */
export const flowRowHref = (row: PurchaseFlowRow) =>
  row.source === "order" ? orderHref(row.projectId, row.id) : quoteHref(row.id);

/** Under the subject: the order's number (and the offer it came from), or the request's offers waiting. */
function Reference({ row }: { row: PurchaseFlowRow }) {
  const t = useTranslations("purchasing.flow");
  if (row.source === "order" && row.orderNumber !== null) {
    return <span className="num text-meta text-muted-foreground">{[orderLabel(row.orderNumber), row.offerCode].filter(Boolean).join(" · ")}</span>;
  }
  return <span className="text-meta text-muted-foreground">{row.offers > 0 ? t("offers", { count: row.offers }) : t("quote")}</span>;
}

/** The day it reached its stage, and the day it was asked for when that was earlier. */
function Dates({ row }: { row: PurchaseFlowRow }) {
  const t = useTranslations("purchasing.flow");
  const f = usePurchaseFormat();
  return (
    <span className="flex flex-col">
      <span className="num whitespace-nowrap">{f.date(row.stageOn)}</span>
      {row.requestedOn && row.requestedOn !== row.stageOn && (
        <span className="text-meta whitespace-nowrap text-muted-foreground">{t("requestedOn", { date: f.date(row.requestedOn) })}</span>
      )}
    </span>
  );
}

export default function FlowList({
  rows,
  showProject,
  canApprove,
  empty,
}: {
  /** The page shown, already filtered. */
  rows: PurchaseFlowRow[];
  /** Every obra's list (the rail's): each row says its obra. */
  showProject: boolean;
  /** The técnico: a row with offers waiting links to where they are approved. */
  canApprove: boolean;
  /** What to say when there is nothing to show. */
  empty: string;
}) {
  const t = useTranslations("purchasing.flow");
  const tk = useTranslations("purchasing.kind");
  const f = usePurchaseFormat();
  const vat = useVatLabel();

  if (rows.length === 0) return <p className="px-[18px] py-6 text-center text-sm text-muted-foreground">{empty}</p>;

  const approves = (row: PurchaseFlowRow) => canApprove && row.stage === "offer_received";
  const approveLink = (row: PurchaseFlowRow) => (
    <Link href={offersViewHref(row.projectId)} className={cn("text-sm font-semibold text-primary hover:underline", touchLink)}>
      {t("approve")}
    </Link>
  );
  const amount = (row: PurchaseFlowRow) => (row.amountCents === null ? <Dash /> : f.money(row.amountCents));

  return (
    <>
      {/* Phones: one card per purchase. */}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0 px-3 pb-3 md:hidden" aria-label={t("cards")}>
        {rows.map((row) => (
          <li key={`${row.source}:${row.id}`} className="relative rounded-xl border bg-card px-4 py-3.5 shadow-card">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <span className="min-w-0 text-meta text-muted-foreground">
                {showProject && <span className="num">{row.projectRef} · </span>}
                <Reference row={row} />
              </span>
              <FlowStagePill row={row} />
            </div>
            <Link href={flowRowHref(row)} className={cn("mt-1.5 block font-semibold hover:text-primary", stretchedLink)}>
              {row.subject}
            </Link>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {row.supplierName} · {tk(row.kind)}
            </div>
            <div className="mt-2.5 flex items-end justify-between gap-2.5 text-sm">
              <Dates row={row} />
              <span className="num font-semibold">{amount(row)}</span>
            </div>
            {approves(row) && <div className="relative mt-2">{approveLink(row)}</div>}
          </li>
        ))}
      </ul>

      {/* From 768px: the table. */}
      <div className="hidden md:block">
        <Table className="min-w-[880px]" aria-label={t("table")}>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-[18px]">{t("columns.purchase")}</TableHead>
              <TableHead>{t("columns.supplier")}</TableHead>
              <TableHead className="text-right">{vat(t("columns.amount"), "excl")}</TableHead>
              <TableHead>{t("columns.date")}</TableHead>
              <TableHead className="pr-[18px]">{t("columns.stage")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={`${row.source}:${row.id}`} className="align-top">
                <TableCell className="max-w-[360px] min-w-[200px] pl-[18px] whitespace-normal">
                  {showProject && (
                    <Link
                      href={purchasesHref(row.projectId)}
                      className={cn("num mr-1.5 text-meta text-muted-foreground hover:text-primary", touchLink)}
                    >
                      {row.projectRef}
                    </Link>
                  )}
                  <Reference row={row} />
                  <br />
                  <Link href={flowRowHref(row)} className={cn("font-semibold text-brand-ink hover:text-primary", touchLink)}>
                    {row.subject}
                  </Link>
                </TableCell>
                <TableCell className="min-w-[150px] whitespace-normal">
                  <div className="font-semibold">{row.supplierName}</div>
                  <div className="text-meta text-muted-foreground">{tk(row.kind)}</div>
                </TableCell>
                <TableCell className="num text-right">{amount(row)}</TableCell>
                <TableCell>
                  <Dates row={row} />
                </TableCell>
                <TableCell className="pr-[18px]">
                  <span className="flex flex-col items-start gap-1">
                    <FlowStagePill row={row} />
                    {approves(row) && approveLink(row)}
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
