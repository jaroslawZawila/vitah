"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Sparkles } from "lucide-react";
import type { DocumentFinding, PurchaseDocumentCheck, SupplierOffer } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import FormError from "../../../../components/FormError";
import { Dot } from "../construction/pills";
import { day, usePurchaseFormat } from "./format";
import { duplicateHref, quoteHref } from "./links";
import { touchLink } from "../../../../components/touch";

// Presentational: the AI's review of an order's or an invoice's PDFs, or of a
// quote request's PDFs and e-mails. It only warns; staff mark warnings as seen
// ("continue") or ask again (after correcting the file). The containers
// (OrderScreen, InvoiceScreen, the quote page's QuoteChecks) run the actions
// and refresh while it runs.

/** Where a page's reviews are, for a link to them (an offer's warning pill). */
export const CHECKS_ANCHOR = "revision-ia";

/**
 * An offer's warnings from the AI on its files, not yet marked as seen: a pill linking to them on its request's page,
 * so the técnico sees them before approving. It never stops the approval.
 */
export function OfferWarningsPill({ offer }: { offer: Pick<SupplierOffer, "quoteId" | "warnings"> }) {
  const t = useTranslations("purchasing.checks");
  if (!offer.warnings) return null;
  return (
    <Link href={`${quoteHref(offer.quoteId)}#${CHECKS_ANCHOR}`} className={cn("rounded-full", touchLink)} title={t("offerWarningsHint")}>
      <Badge variant="warn">
        <Sparkles aria-hidden className="size-3" />
        {t("status.warnings", { count: offer.warnings })}
      </Badge>
    </Link>
  );
}

/** Whether a review is still under way (the page re-reads until it ends). */
export const reviewing = (checks: PurchaseDocumentCheck[]) => checks.some((c) => c.status === "pending" || c.status === "running");

function CheckState({ check }: { check: PurchaseDocumentCheck }) {
  const t = useTranslations("purchasing.checks.status");
  if (check.status === "pending" || check.status === "running") return <Badge variant="info"><Dot />{t("reviewing")}</Badge>;
  if (check.status === "skipped") return <Badge variant="outline">{t("skipped")}</Badge>;
  const warnings = check.findings.length;
  if (check.status === "failed" && warnings === 0) return <Badge variant="outline">{t("failed")}</Badge>;
  if (warnings === 0) return <Badge variant="good"><Dot />{t("clear")}</Badge>;
  return (
    <Badge variant={check.dismissedAt ? "outline" : "warn"}>
      <Dot />
      {t("warnings", { count: warnings })}
    </Badge>
  );
}

function Finding({ finding }: { finding: DocumentFinding }) {
  const t = useTranslations("purchasing.checks.kinds");
  const locale = useLocale();
  return (
    <li className="flex flex-col gap-0.5">
      <b className="text-sm">{t(finding.kind)}</b>
      {finding.duplicate ? (
        <span className="text-meta text-muted-foreground">
          {t("duplicateOf")}{" "}
          <Link href={duplicateHref(finding.duplicate)} className={cn("font-medium text-brand-ink hover:text-primary", touchLink)}>
            {finding.duplicate.label}
          </Link>
        </span>
      ) : (
        finding.detail && <span className="text-meta text-muted-foreground">{locale === "en" ? finding.detail.en : finding.detail.es}</span>
      )}
    </li>
  );
}

/** The reviews of the page's PDFs, newest first: what the AI saw, and what to do about it. */
export function DocumentChecks({
  checks,
  canManage,
  pending,
  error,
  onRecheck,
  onDismiss,
}: {
  checks: PurchaseDocumentCheck[];
  canManage: boolean;
  pending: boolean;
  error?: string;
  onRecheck: (check: PurchaseDocumentCheck) => void;
  onDismiss: (check: PurchaseDocumentCheck) => void;
}) {
  const t = useTranslations("purchasing.checks");
  const f = usePurchaseFormat();
  return (
    <section id={CHECKS_ANCHOR} className={cn(cardVariants(), "scroll-mt-4")} aria-labelledby="checks-title">
      <div>
        <h2 id="checks-title" className="flex items-center gap-2 text-[22px]">
          <Sparkles aria-hidden className="size-5 text-primary" />
          {t("title")}
        </h2>
        <p className="mt-1 text-meta text-muted-foreground">{t("intro")}</p>
      </div>
      <ul className="m-0 flex list-none flex-col p-0" aria-label={t("title")}>
        {checks.map((check) => {
          const settled = check.status !== "pending" && check.status !== "running";
          const seen = !!check.dismissedAt;
          return (
            <li key={check.id} className="flex flex-col gap-2 border-t py-3 first:border-t-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <b className="min-w-0 text-sm [overflow-wrap:anywhere]">{check.label}</b>
                <span className="text-meta text-muted-foreground">{t(`subject.${check.subject}`)}</span>
                <CheckState check={check} />
                {canManage && settled && (
                  <span className="ml-auto flex gap-1">
                    {check.findings.length > 0 && !seen && (
                      <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => onDismiss(check)}>
                        {t("dismiss")}
                      </Button>
                    )}
                    <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => onRecheck(check)} aria-label={t("recheckOf", { label: check.label })}>
                      {t("recheck")}
                    </Button>
                  </span>
                )}
              </div>
              {check.findings.length > 0 && (
                <ul className={cn("m-0 flex list-none flex-col gap-1.5 border-l-2 p-0 pl-3", seen ? "border-border opacity-70" : "border-warn")}>
                  {check.findings.map((finding, index) => (
                    <Finding key={index} finding={finding} />
                  ))}
                </ul>
              )}
              {(seen || check.checkedAt || check.status === "skipped") && (
                <p className="m-0 text-meta text-muted-foreground">
                  {seen
                    ? t("seen", { by: check.dismissedBy ?? "—", date: f.date(day(check.dismissedAt!)) })
                    : check.status === "skipped"
                      ? t(check.reason === "unsupported" ? "unsupportedHint" : "skippedHint")
                      : t("checked", { date: f.date(day(check.checkedAt!)) })}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <FormError namespace="purchasing.errors" error={error} />
    </section>
  );
}
