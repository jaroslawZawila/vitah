"use client";

import Link from "next/link";
import { Download } from "lucide-react";
import { useTranslations } from "next-intl";
import type { BudgetPdfKind } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import BackLink from "../../../../components/BackLink";
import PageHeader from "../../../../components/PageHeader";

/**
 * Presentational: a revision's PDF in the browser's viewer, with the
 * general/detailed switch and a download. Drafts are rendered on the fly,
 * marked "BORRADOR"; an issued revision shows what was sent.
 */
export default function BudgetPdfScreen({
  backHref,
  hrefs,
  fileUrl,
  kind,
  draft,
}: {
  backHref: string;
  /** This page for each kind of PDF. */
  hrefs: Record<BudgetPdfKind, string>;
  fileUrl: string;
  kind: BudgetPdfKind;
  draft: boolean;
}) {
  const t = useTranslations("budget.pdf");
  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        back={<BackLink href={backHref} />}
        title={t("title")}
        description={t(draft ? "draftHint" : "issuedHint")}
        actions={
          <a href={fileUrl} download className={buttonVariants()}>
            <Download aria-hidden />
            {t("download")}
          </a>
        }
      />
      {/* The viewer: its dark bar picks which PDF it shows. */}
      <div className="overflow-hidden rounded-[14px] border bg-rail">
        <div className="m-2.5 inline-flex rounded-[10px] bg-white/10 p-0.5" role="tablist" aria-label={t("kind")}>
          {(["general", "detailed"] as const).map((key) => (
            <Link
              key={key}
              href={hrefs[key]}
              role="tab"
              aria-selected={key === kind}
              className={cn("inline-flex min-h-9 items-center rounded-lg px-3.5 text-sm font-semibold text-rail-muted pointer-coarse:min-h-11", key === kind && "bg-rail-foreground text-rail")}
            >
              {t(key)}
            </Link>
          ))}
        </div>
        <iframe title={t(kind)} src={fileUrl} className="block h-[calc(100vh-300px)] min-h-[600px] w-full bg-white" />
      </div>
    </div>
  );
}
