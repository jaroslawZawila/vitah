"use client";

import { useTranslations } from "next-intl";
import type { CompanyStatus, DocState, WorkerAccessStatus } from "@repo/core/contract";
import { StatusPill } from "@/components/ui/status-pill";
import { ACCESS_TONE, COMPANY_STATUS_TONE, DOC_STATE_TONE } from "./display";

// Presentational: the status pills of the Subcontratas pages.

export function CompanyStatusBadge({ status, className }: { status: CompanyStatus; className?: string }) {
  const t = useTranslations("subcontractors.status");
  return (
    <StatusPill tone={COMPANY_STATUS_TONE[status]} className={className}>{t(status)}</StatusPill>
  );
}

export function AccessBadge({ status, className }: { status: WorkerAccessStatus; className?: string }) {
  const t = useTranslations("subcontractors.access");
  return (
    <StatusPill tone={ACCESS_TONE[status]} className={className}>{t(status)}</StatusPill>
  );
}

/**
 * A document's state. Expiring documents count down ("18 días"); `short` is the
 * compact form for table cells (OK, Falta, Validar…).
 */
export function DocStateBadge({
  state,
  daysLeft,
  short = false,
  className,
}: {
  state: DocState;
  daysLeft: number | null;
  short?: boolean;
  className?: string;
}) {
  const t = useTranslations("subcontractors");
  const label =
    state === "expiring" && daysLeft !== null
      ? t("daysLeft", { count: daysLeft })
      : short
        ? t(`short.${state === "validated" ? "ok" : state}`)
        : t(`docState.${state}`);
  return (
    <StatusPill tone={DOC_STATE_TONE[state]} className={className}>{label}</StatusPill>
  );
}
