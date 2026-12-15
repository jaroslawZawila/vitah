"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  companyType,
  maskIdNumber,
  worstAvailability,
  type DocAvailability,
  type PurchaseSupplierItem,
  type SupplierDocCounts,
} from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Dash } from "../../projects/[id]/components/construction/SummaryTable";
import { Dot } from "../../projects/[id]/components/construction/pills";
import { usePurchaseFormat } from "../../projects/[id]/components/purchasing/format";
import { supplierHref } from "../../projects/[id]/components/purchasing/links";
import { stretchedLink, touchLink } from "../../components/touch";
import { useVatLabel } from "../../components/vat-basis";

// Presentational: Compras › Proveedores, every company as a supplier. The
// container (SuppliersScreen) filters.

/** "Proveedor de material", "Empresa subcontratista", "Autónomo". */
export function useSupplierType() {
  const ty = useTranslations("subcontractors.fields.types");
  return (s: Pick<PurchaseSupplierItem, "kind" | "suppliesOnly">) => ty(`${companyType(s)}.label`);
}

export const AVAILABILITY_TONE = { available: "good", pending: "yel", expired: "destructive" } as const satisfies Record<
  DocAvailability,
  string
>;

/**
 * A supplier's documents as one pill: the worst of them ("2 caducados", "1 pendiente", "Disponible"), or
 * "No aplica (sin CAE)" for a material supplier. `full` (its page's header) says what it counts and adds the pending
 * ones beside expired ones.
 */
export function DocsPill({ docs, full = false }: { docs: SupplierDocCounts | null; full?: boolean }) {
  const t = useTranslations("purchasing.suppliers.docs");
  if (!docs) return <Badge variant="outline">{t("noCae")}</Badge>;
  const worst = worstAvailability(docs);
  const text = full ? `header_${worst}` : worst === "available" ? "available" : `${worst}Count`;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge variant={AVAILABILITY_TONE[worst]}>
        <Dot />
        {t(text, { count: docs[worst] })}
      </Badge>
      {full && worst === "expired" && docs.pending > 0 && (
        <Badge variant={AVAILABILITY_TONE.pending}>{t("pendingCount", { count: docs.pending })}</Badge>
      )}
    </span>
  );
}

/** Owed, and of it past due: "1.254,00" over "1.254,00 vencido". */
function Owed({ supplier }: { supplier: PurchaseSupplierItem }) {
  const t = useTranslations("purchasing.suppliers.list");
  const f = usePurchaseFormat();
  if (supplier.outstandingCents === 0) return <Dash />;
  return (
    <>
      <span className="font-semibold">{f.amount(supplier.outstandingCents)}</span>
      {supplier.overdueCents > 0 && (
        <span className="block text-meta text-bad">{t("overdue", { amount: f.amount(supplier.overdueCents) })}</span>
      )}
    </>
  );
}

const sum = (suppliers: PurchaseSupplierItem[], key: "contractedCents" | "invoicedCents" | "paidCents" | "outstandingCents") =>
  suppliers.reduce((total, s) => total + s[key], 0);

/** The suppliers: cards on phones, a table from 768px with the shown ones' totals; each links to its page. */
export function SupplierList({ suppliers, empty }: { suppliers: PurchaseSupplierItem[]; empty: string }) {
  const t = useTranslations("purchasing.suppliers.list");
  const f = usePurchaseFormat();
  const vat = useVatLabel();
  const typeOf = useSupplierType();
  if (suppliers.length === 0) return <p className="px-[18px] py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  const name = (supplier: PurchaseSupplierItem, className?: string) => (
    <Link href={supplierHref(supplier.id)} className={cn("font-semibold text-brand-ink hover:text-primary", className)}>
      {supplier.legalName}
    </Link>
  );
  const what = (supplier: PurchaseSupplierItem) => `${typeOf(supplier)} · ${maskIdNumber(supplier.taxId)}`;
  const money = (cents: number) => (cents ? f.amount(cents) : <Dash />);
  return (
    <>
      {/* Phones: one card per supplier. */}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0 px-3 pb-3 md:hidden" aria-label={t("cards")}>
        {suppliers.map((supplier) => (
          <li key={supplier.id} className="relative rounded-xl border bg-card px-4 py-3.5 shadow-card">
            <div className="flex items-start justify-between gap-2.5">
              {name(supplier, cn("min-w-0 [overflow-wrap:anywhere]", stretchedLink))}
              {supplier.supplierCode && <span className="num text-meta text-muted-foreground">{supplier.supplierCode}</span>}
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">{what(supplier)}</div>
            <div className="mt-2.5 flex items-end justify-between gap-2.5 text-sm">
              <span className="num">
                {supplier.orders === 0 ? t("noOrders") : t("contractedShort", { amount: f.amount(supplier.contractedCents) })}
              </span>
              <span className="num text-right">
                <Owed supplier={supplier} />
              </span>
            </div>
            <div className="mt-2">
              <DocsPill docs={supplier.docs} />
            </div>
          </li>
        ))}
      </ul>

      {/* From 768px: the table. */}
      <div className="hidden md:block">
        <Table className="min-w-[1040px]" aria-label={t("table")}>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-[18px]">{t("code")}</TableHead>
              <TableHead>{t("supplier")}</TableHead>
              <TableHead className="text-right">{t("projectsCol")}</TableHead>
              <TableHead className="text-right">{t("contracted")}</TableHead>
              <TableHead className="text-right">{t("invoiced")}</TableHead>
              <TableHead className="text-right">{t("paid")}</TableHead>
              <TableHead className="text-right">{vat(t("outstanding"))}</TableHead>
              <TableHead className="pr-[18px]">{t("documentation")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {suppliers.map((supplier) => (
              <TableRow key={supplier.id}>
                <TableCell className="num pl-[18px] text-muted-foreground">{supplier.supplierCode ?? <Dash />}</TableCell>
                <TableCell className="min-w-[240px] whitespace-normal">
                  {name(supplier, touchLink)}
                  <div className="mt-0.5 text-meta text-muted-foreground">{what(supplier)}</div>
                </TableCell>
                <TableCell className="num text-right">{supplier.projects || <Dash />}</TableCell>
                <TableCell className="num text-right">
                  {supplier.orders === 0 ? <span className="text-muted-foreground">{t("noOrders")}</span> : money(supplier.contractedCents)}
                </TableCell>
                <TableCell className="num text-right">{money(supplier.invoicedCents)}</TableCell>
                <TableCell className="num text-right">{money(supplier.paidCents)}</TableCell>
                <TableCell className="num text-right">
                  <Owed supplier={supplier} />
                </TableCell>
                <TableCell className="pr-[18px]">
                  <DocsPill docs={supplier.docs} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="pl-[18px]">{t("total")}</TableCell>
              <TableCell className="text-muted-foreground">{t("totalSuppliers", { count: suppliers.length })}</TableCell>
              <TableCell />
              <TableCell className="num text-right">{f.amount(sum(suppliers, "contractedCents"))}</TableCell>
              <TableCell className="num text-right">{f.amount(sum(suppliers, "invoicedCents"))}</TableCell>
              <TableCell className="num text-right">{f.amount(sum(suppliers, "paidCents"))}</TableCell>
              <TableCell className="num text-right">{f.amount(sum(suppliers, "outstandingCents"))}</TableCell>
              <TableCell className="pr-[18px]" />
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </>
  );
}
