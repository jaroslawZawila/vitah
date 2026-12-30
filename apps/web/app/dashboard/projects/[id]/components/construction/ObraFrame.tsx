"use client";

import Link from "next/link";
import { useRef } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import PageHeader from "../../../../components/PageHeader";
import { tabCurrent, tabItem, tabStrip } from "../../../../components/tab-strip";
import { useActiveInView } from "../../../../components/useActiveInView";
import { OBRA_TABS, obraHref, type ObraTab } from "./links";

/** What every Obra page's header needs. */
export type ObraHeader = { openIssues: number };

/**
 * Presentational: an Obra page's header (title, what the page is for, and
 * its sources or actions on the right) above the sub-navigation
 * Resumen · Planificación · Costes · Hitos · Incidencias · Fotos.
 * On a phone the sub-navigation comes straight after the title and the aside
 * after it, as the page's first content (PageHeader's `tabsFollow`).
 */
export default function ObraFrame({
  projectId,
  header,
  current,
  title,
  description,
  aside,
  children,
}: {
  projectId: string;
  header: ObraHeader;
  current: ObraTab;
  title: React.ReactNode;
  description?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("construction.tabs");
  const tabs = useRef<HTMLElement>(null);
  useActiveInView(tabs, current);

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader title={title} description={description} actions={aside} tabsFollow />

      {/* `relative`: the count's screen-reader text (absolute) stays inside the strip, which clips it. */}
      <nav ref={tabs} aria-label={t("label")} className={cn(tabStrip, "max-sm:-order-1")}>
        {OBRA_TABS.map((tab) => {
          const on = tab === current;
          return (
            <Link
              key={tab}
              href={obraHref(projectId, tab)}
              aria-current={on ? "page" : undefined}
              className={cn(tabItem, on && tabCurrent)}
            >
              {t(tab)}
              {tab === "issues" && header.openIssues > 0 && (
                <span className="rounded-full bg-border px-[7px] py-px font-mono text-xs text-foreground/80">
                  {header.openIssues}
                  <span className="sr-only"> {t("openIssues", { count: header.openIssues })}</span>
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {children}
    </div>
  );
}
