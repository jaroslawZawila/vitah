import type { ComponentProps } from "react";
import { useTranslations } from "next-intl";
import type { BudgetRevisionStatus, BudgetRevisionSummary } from "@repo/core/contract";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { useObraFormat } from "../obra/format";

const TONE: Record<BudgetRevisionStatus, StatusTone> = {
  draft: "idle",
  issued: "active",
  accepted: "done",
  rejected: "blocked",
  superseded: "idle",
};

/**
 * Presentational: "Rev.1 · Borrador" as a status pill. Other pill props pass
 * through (`render` makes it a button, `children` follow the label).
 */
export default function RevisionPill({
  number,
  status,
  children,
  ...props
}: { number: number; status: BudgetRevisionStatus } & Omit<ComponentProps<typeof StatusPill>, "tone">) {
  const t = useTranslations("budget.revisionPill");
  return (
    <StatusPill tone={TONE[status]} {...props}>
      {t("label", { number, status: t(`status.${status}`) })}
      {children}
    </StatusPill>
  );
}

/** A revision's dates as one line: "Emitida el 14 oct 2026 · aceptada el 2 nov 2026". */
export function useRevisionDates() {
  const t = useTranslations("budget.revisionMenu");
  const f = useObraFormat();
  return (r: BudgetRevisionSummary) =>
    [
      r.issuedOn ? t("issuedOn", { date: f.date(r.issuedOn) }) : t("draft"),
      r.acceptedAt && t("acceptedOn", { date: f.date(r.acceptedAt.slice(0, 10)) }),
    ]
      .filter(Boolean)
      .join(" · ");
}
