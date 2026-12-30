"use client";

// Container for Compras › Facturas: the supplier invoices of the company,
// owed first. Read-only; invoices are registered on their own form. The list
// is paged and filtered on the server: the filters live in the URL
// (../list-query), and changing one loads its first page. The views in
// ../components take props only.

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import type { TenantInvoices } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { Pager } from "@/components/ui/pager";
import { cn } from "@/lib/utils";
import { useListQuery, useSearchText } from "../../components/useListQuery";
import PageHeader from "../../components/PageHeader";
import { FilterBar, FilterSelect, SearchFilter } from "../../components/filters";
import { newInvoiceHref } from "../../projects/[id]/components/purchasing/links";
import { InvoiceKpis, InvoiceTable } from "../components/InvoiceListViews";
import { hasInvoicesFilter, type InvoicesQuery } from "../list-query";

const GROUPS = ["all", "open", "overdue", "paid", "credit"] as const;

export default function InvoicesScreen({
  invoices,
  canManage,
  query,
}: {
  /** The page of invoices the URL asks for. */
  invoices: TenantInvoices;
  canManage: boolean;
  /** The filters as the URL has them. */
  query: InvoicesQuery;
}) {
  const t = useTranslations("purchasing.invoices");
  const list = useListQuery();
  const [text, setText] = useSearchText(query.query, (q) => list.set({ q }));

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canManage && (
            <Link href={newInvoiceHref()} className={cn(buttonVariants(), "max-sm:w-full")}>
              <Plus aria-hidden />
              {t("new")}
            </Link>
          )
        }
      />

      <InvoiceKpis summary={invoices.summary} />

      <section
        className={cn(cardVariants({ size: "flush" }), "pb-1.5", list.pending && "opacity-70")}
        aria-label={t("tableTitle")}
        aria-busy={list.pending}
      >
        <FilterBar>
          <SearchFilter label={t("search")} value={text} onChange={setText} />
          <FilterSelect
            id="invoices-group"
            label={t("groups.label")}
            value={query.group}
            onChange={(group) => list.set({ estado: group === "all" ? null : group })}
            options={GROUPS.map((key) => ({ value: key, label: t(`groups.${key}`), count: invoices.groupCounts[key] }))}
          />
          <FilterSelect
            id="invoices-project"
            label={t("project")}
            value={query.projectId}
            onChange={(obra) => list.set({ obra })}
            options={[{ value: "", label: t("allProjects") }, ...invoices.projects.map((p) => ({ value: p.id, label: `${p.ref} ${p.address}` }))]}
          />
          <FilterSelect
            id="invoices-supplier"
            label={t("supplier")}
            value={query.supplierId}
            onChange={(proveedor) => list.set({ proveedor })}
            options={[{ value: "", label: t("allSuppliers") }, ...invoices.suppliers.map((s) => ({ value: s.id, label: s.name }))]}
          />
        </FilterBar>
        <InvoiceTable invoices={invoices.invoices} today={invoices.today} empty={hasInvoicesFilter(query) ? t("noMatch") : t("none")} />
        <Pager paging={invoices.paging} hrefOf={list.pageHref} />
      </section>
    </div>
  );
}
