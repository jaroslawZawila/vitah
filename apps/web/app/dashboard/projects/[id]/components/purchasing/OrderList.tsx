"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { orderLabel, type PurchaseOrderListItem } from "@repo/core/contract";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DateRange } from "../../../../components/DateRange";
import { useVatLabel } from "../../../../components/vat-basis";
import { Dash } from "../construction/SummaryTable";
import { usePurchaseFormat } from "./format";
import { contractedCents } from "./orders";
import { LatePill, PurchaseStatusPill } from "./pills";
import { cn } from "@/lib/utils";
import { stretchedLink, touchLink } from "../../../../components/touch";

function When({ order }: { order: PurchaseOrderListItem }) {
  const f = usePurchaseFormat();
  const when = f.when(order);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {when ? <DateRange text={when} /> : <span className="num">—</span>}
      {order.lateDays !== null && <LatePill days={order.lateDays} />}
    </span>
  );
}

/**
 * Presentational: one supplier's orders (its Compras and Subcontratas fichas), with the obra of each, as a table
 * from 768px and as cards on phones, ending with what they contract (pending and cancelled ones don't add up).
 * Compras' own lists are the one list (./FlowViews).
 */
export default function OrderList({
  orders,
  orderHref,
  projectHref,
  empty,
}: {
  orders: PurchaseOrderListItem[];
  orderHref: (order: PurchaseOrderListItem) => string;
  /** The obra's Compras tab. */
  projectHref: (order: PurchaseOrderListItem) => string;
  /** What to say when there is nothing to show. */
  empty: string;
}) {
  const t = useTranslations("purchasing.list");
  const f = usePurchaseFormat();
  const vat = useVatLabel();

  if (orders.length === 0) {
    return <p className="px-[18px] py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  }

  const chapters = (order: PurchaseOrderListItem) => order.chapterCodes.join(", ");

  return (
    <>
      {/* Phones: one card per order. */}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0 px-3 pb-3 md:hidden" aria-label={t("cards")}>
        {orders.map((order) => (
          <li key={order.id} className="relative rounded-xl border bg-card px-4 py-3.5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <span className="num min-w-0 font-semibold text-brand-ink">
                <span className="font-normal text-muted-foreground">{order.projectRef} · </span>
                <Link href={orderHref(order)} className={cn("hover:text-primary", stretchedLink)}>
                  {orderLabel(order.number)}
                </Link>
                {order.chapterCodes.length > 0 && (
                  <span className="font-normal text-muted-foreground"> · {t("chapterShort", { codes: chapters(order) })}</span>
                )}
              </span>
              <PurchaseStatusPill status={order.status} />
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">{order.description}</div>
            <div className="mt-2.5 flex items-center justify-between gap-2.5 text-sm">
              <When order={order} />
              <span className="num font-semibold">{f.money(order.amountCents)}</span>
            </div>
          </li>
        ))}
      </ul>

      {/* From 768px: the table. */}
      <div className="hidden md:block">
        <Table className="min-w-[940px]" aria-label={t("table")}>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-[18px]">{t("projectNumber")}</TableHead>
              <TableHead>{t("concept")}</TableHead>
              <TableHead className="text-right">{vat(t("amount"), "excl")}</TableHead>
              <TableHead className="text-right">{t("invoiced")}</TableHead>
              <TableHead>{t("when")}</TableHead>
              <TableHead className="pr-[18px]">{t("status")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.id}>
                <TableCell className="pl-[18px] whitespace-nowrap">
                  <Link href={projectHref(order)} className={cn("num text-meta text-muted-foreground hover:text-primary", touchLink)}>
                    {order.projectRef}
                  </Link>
                  <br />
                  <Link href={orderHref(order)} className={cn("num font-semibold text-brand-ink hover:text-primary", touchLink)}>
                    {orderLabel(order.number)}
                  </Link>
                </TableCell>
                <TableCell className="max-w-[300px] min-w-[150px] whitespace-normal">
                  {order.description}
                  {order.chapterCodes.length > 0 && (
                    <span className="num text-meta text-muted-foreground"> {t("chapterShort", { codes: chapters(order) })}</span>
                  )}
                </TableCell>
                <TableCell className="num text-right">{f.amount(order.amountCents)}</TableCell>
                <TableCell className="num text-right text-muted-foreground">
                  {order.invoicedCents ? f.ratio(order.invoicedCents, order.amountCents) : <Dash />}
                </TableCell>
                <TableCell>
                  <When order={order} />
                </TableCell>
                <TableCell className="pr-[18px]">
                  <PurchaseStatusPill status={order.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="hover:bg-transparent">
              <TableCell className="pl-[18px]" colSpan={2}>
                {vat(t("supplierFooter"), "excl")}
              </TableCell>
              <TableCell className="num text-right">{f.amount(contractedCents(orders))}</TableCell>
              <TableCell colSpan={3} className="pr-[18px] text-meta font-normal text-muted-foreground">
                {t("notCounted")}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </>
  );
}
