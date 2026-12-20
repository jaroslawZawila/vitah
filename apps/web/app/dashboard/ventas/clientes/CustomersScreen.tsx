"use client";

// Container for Ventas › Clientes' list: the search (in the URL, searched on the server) and the way to a new one.

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { CustomerListItem } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useListQuery, useSearchText } from "../../components/useListQuery";
import { SearchFilter } from "../../projects/[id]/components/purchasing/Filters";
import SalesTabs from "../SalesTabs";
import CustomerList from "./components/CustomerList";
import { newCustomerHref } from "./components/links";

export default function CustomersScreen({
  customers,
  q,
  canCreate,
}: {
  customers: CustomerListItem[];
  q: string;
  canCreate: boolean;
}) {
  const t = useTranslations("customers");
  const list = useListQuery();
  const [text, setText] = useSearchText(q, (next) => list.set({ q: next }));
  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <span className="eyebrow">{t("eyebrow")}</span>
          <h1 className="mt-1.5">{t("title")}</h1>
          <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        {canCreate && (
          <Link
            href={newCustomerHref()}
            className={cn(buttonVariants(), "self-start md:self-auto")}
          >
            + {t("new")}
          </Link>
        )}
      </header>
      <SalesTabs />
      {/* A row: SearchFilter grows along it (its flex basis would be a height in this column). */}
      <div className="flex">
        <SearchFilter label={t("search")} value={text} onChange={setText} className="sm:max-w-[420px]" />
      </div>
      <div
        aria-busy={list.pending}
        className={cn(list.pending && "opacity-60")}
      >
        <CustomerList customers={customers} searched={q !== ""} />
      </div>
    </div>
  );
}
