"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { tabCurrent, tabItem, tabStrip } from "../../../components/tab-strip";
import { useActiveInView } from "../../../components/useActiveInView";
import { COMPANY_TABS, type CompanyTab } from "./tabs";

/** Presentational: the ficha's sections, with optional counts. */
export default function CompanyTabs({
  tab,
  tabs = COMPANY_TABS,
  counts,
  onChange,
}: {
  tab: CompanyTab;
  /** The ficha's tabs (fewer for a material supplier). */
  tabs?: readonly CompanyTab[];
  counts: Partial<Record<CompanyTab, number>>;
  onChange: (tab: CompanyTab) => void;
}) {
  const t = useTranslations("subcontractors.company.tabs");
  const strip = useRef<HTMLDivElement>(null);
  useActiveInView(strip, tab);
  return (
    <div ref={strip} role="tablist" aria-label={t("label")} className={cn(tabStrip, "max-sm:-order-1")}>
      {tabs.map((key) => {
        const on = key === tab;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={on}
            aria-controls={`panel-${key}`}
            onClick={() => onChange(key)}
            className={cn(tabItem, on && tabCurrent)}
          >
            {t(key)}
            {counts[key] !== undefined && (
              <span className="num rounded-full bg-raise px-1.5 text-xs">{counts[key]}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
