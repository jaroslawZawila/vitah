"use client";

// Container for Compras › Proveedores: every company as a supplier, with what
// it was ordered, invoiced, paid and is owed, and how its documentation stands.
// Read-only: it only filters. The views in ../components take props only.

import { useDeferredValue, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { normalizeIdNumber, type PurchaseSupplierItem, type TenantSuppliers } from "@repo/core/contract";
import { textMatcher } from "@repo/core/format";
import { buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import PageHeader from "../../components/PageHeader";
import { FilterBar, FilterSelect, SearchFilter, Segmented } from "../../components/filters";
import { NEW_COMPANY_HREF } from "../../subcontratas/components/display";
import { SupplierList } from "../components/SupplierPurchasingViews";

const GROUPS = ["withOrders", "owed", "overdue", "docExpired", "all"] as const;
type Group = (typeof GROUPS)[number];

const TYPES = ["all", "subcontract", "supplier"] as const;
type SupplierType = (typeof TYPES)[number];

const inGroup = (supplier: PurchaseSupplierItem, group: Group) => {
  switch (group) {
    case "all":
      return true;
    case "withOrders":
      return supplier.orders > 0;
    case "owed":
      return supplier.outstandingCents > 0;
    case "overdue":
      return supplier.overdueCents > 0;
    case "docExpired":
      return (supplier.docs?.expired ?? 0) > 0;
  }
};

const ofType = (supplier: PurchaseSupplierItem, type: SupplierType) =>
  type === "all" || (type === "supplier") === supplier.suppliesOnly;

export default function SuppliersScreen({ suppliers }: { suppliers: TenantSuppliers }) {
  const t = useTranslations("purchasing.suppliers");
  const [group, setGroup] = useState<Group>("withOrders");
  const [type, setType] = useState<SupplierType>("all");
  const [query, setQuery] = useState("");
  const searched = useDeferredValue(query.trim().toLowerCase());
  const all = suppliers.suppliers;
  // By name, by CIF and by code when the text is one ("prv025", "25"): every code has "prv" in it, so a few letters
  // of a name must not match them all. A CIF needs three characters at least, as a code's digits.
  const asCode = /^(prv\d*|\d+)$/.test(searched);
  // A CIF as typed ("B-39 123450") against its stored form.
  const taxText = normalizeIdNumber(searched);
  const named = textMatcher(searched);
  const matching = all.filter(
    (s) =>
      ofType(s, type) &&
      (!searched ||
        named(s.legalName) ||
        (asCode && s.supplierCode?.toLowerCase().includes(searched)) ||
        (taxText.length >= 3 && s.taxId.includes(taxText))),
  );
  const shown = matching.filter((s) => inGroup(s, group));

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          suppliers.canManage && (
            <Link href={NEW_COMPANY_HREF} className={cn(buttonVariants(), "max-sm:w-full")}>
              <Plus aria-hidden />
              {t("register")}
            </Link>
          )
        }
      />

      <section className={cn(cardVariants({ size: "flush" }), "pb-1.5")} aria-label={t("list.title")}>
        <FilterBar>
          <SearchFilter label={t("search")} value={query} onChange={setQuery} />
          <Segmented
            label={t("groups.label")}
            value={group}
            onChange={setGroup}
            options={GROUPS.map((key) => ({ key, label: t(`groups.${key}`), count: matching.filter((s) => inGroup(s, key)).length }))}
          />
          <FilterSelect
            id="suppliers-type"
            label={t("type.label")}
            value={type}
            onChange={(value) => setType(value as SupplierType)}
            options={TYPES.map((key) => ({ value: key, label: t(`type.${key}`) }))}
          />
        </FilterBar>
        <SupplierList suppliers={shown} empty={all.length === 0 ? t("none") : t("noMatch")} />
      </section>
      <p className="max-w-[860px] text-meta leading-normal text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
