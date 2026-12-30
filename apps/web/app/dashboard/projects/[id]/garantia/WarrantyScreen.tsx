"use client";

// The project's Garantía tab: what the client sent from the app. Staff handle
// each claim on its own page; the list only filters (no actions here).

import { useState } from "react";
import { useTranslations } from "next-intl";
import { OPEN_WARRANTY_STATUSES, type ProjectWarranty } from "@repo/core/contract";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import EmptyState from "../components/EmptyState";
import { SleepingCamera } from "../components/illustrations";
import { FilterBar, FilterSelect } from "../../../components/filters";
import PageHeader from "../../../components/PageHeader";
import { ClaimList, CoverageCard } from "../components/warranty/WarrantyViews";

type Filter = "open" | "all";

export default function WarrantyScreen({
  projectId,
  warranty,
}: {
  projectId: string;
  warranty: ProjectWarranty;
}) {
  const t = useTranslations("warranty");
  const [filter, setFilter] = useState<Filter>("open");
  const open = warranty.claims.filter((claim) => OPEN_WARRANTY_STATUSES.includes(claim.status));
  const shown = filter === "open" ? open : warranty.claims;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("title")} description={t("summary")} />
      <CoverageCard info={warranty} />
      {warranty.claims.length === 0 ? (
        <EmptyState illustration={<SleepingCamera />} title={t("list.emptyTitle")} text={t("list.emptyText")} />
      ) : (
        <section className={cn(cardVariants({ size: "flush" }), "gap-0")} aria-labelledby="warranty-claims-title">
          <FilterBar className="justify-between">
            <h2 id="warranty-claims-title">{t("list.title")}</h2>
            <FilterSelect
              id="warranty-filter"
              label={t("list.filter")}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "open", label: t("list.open"), count: open.length },
                { value: "all", label: t("list.all"), count: warranty.claims.length },
              ]}
            />
          </FilterBar>
          {shown.length === 0 ? (
            <p className="border-t px-[18px] py-6 text-center text-sm text-muted-foreground">{t("list.noneOpen")}</p>
          ) : (
            <ClaimList claims={shown} href={(claim) => `/dashboard/projects/${projectId}/garantia/${claim.id}`} />
          )}
        </section>
      )}
    </div>
  );
}
