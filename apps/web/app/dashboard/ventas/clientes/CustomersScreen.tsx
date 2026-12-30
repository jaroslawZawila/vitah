"use client";

// Container for Ventas › Clientes' list: the search (in the URL, searched on the server) and the way to a new one.

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import type { CustomerListItem } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useListQuery, useSearchText } from "../../components/useListQuery";
import { FilterBar, SearchFilter } from "../../components/filters";
import PageHeader from "../../components/PageHeader";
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
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canCreate && (
            <Link
              href={newCustomerHref()}
              className={cn(buttonVariants(), "max-sm:w-full")}
            >
              <Plus aria-hidden />
              {t("new")}
            </Link>
          )
        }
      />
      <section
        className={cn(cardVariants({ size: "flush" }), "pb-1.5", list.pending && "opacity-70")}
        aria-label={t("list")}
        aria-busy={list.pending}
      >
        <FilterBar>
          <SearchFilter label={t("search")} value={text} onChange={setText} />
        </FilterBar>
        <CustomerList customers={customers} searched={q !== ""} />
      </section>
    </div>
  );
}
