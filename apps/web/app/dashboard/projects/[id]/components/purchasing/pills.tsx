"use client";

import { useTranslations } from "next-intl";
import type {
  CompanyStatus,
  PurchaseInvoiceState,
  PurchaseKind,
  PurchaseFlowRow,
  PurchaseFlowStage,
  PurchaseProgress,
  PurchaseStatus,
} from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { COMPANY_STATUS_TONE } from "../../../../subcontratas/components/display";

// Presentational: the Compras pages' pills.

const PURCHASE_STATUS_TONE: Record<PurchaseStatus, StatusTone> = {
  pending: "attention",
  ordered: "active",
  confirmed: "active",
  in_transit: "active",
  delivered: "done",
  contracted: "active",
  finished: "done",
  cancelled: "blocked",
};

export function PurchaseStatusPill({ status, className }: { status: PurchaseStatus; className?: string }) {
  const t = useTranslations("purchasing.status");
  return (
    <StatusPill tone={PURCHASE_STATUS_TONE[status]} className={className}>{t(status)}</StatusPill>
  );
}

const STAGE_TONE: Record<PurchaseFlowStage, StatusTone> = {
  requested: "active",
  offer_received: "attention",
  order_pending: "attention",
  ordered: "active",
  cancelled: "blocked",
};

/**
 * Where a purchase is in Compras' one list: its stage, by the name its own page gives it; once its order is placed,
 * the order's own status, with the stage it is filed under below. A late delivery says so.
 */
export function FlowStagePill({ row }: { row: Pick<PurchaseFlowRow, "stage" | "orderStatus" | "lateDays"> }) {
  const t = useTranslations("purchasing.flow.stages");
  const placed = row.stage === "ordered" ? row.orderStatus : null;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {placed ? <PurchaseStatusPill status={placed} /> : <StatusPill tone={STAGE_TONE[row.stage]}>{t(row.stage)}</StatusPill>}
        {row.lateDays !== null && <LatePill days={row.lateDays} />}
      </span>
      {placed && <span className="text-meta text-muted-foreground">{t("ordered")}</span>}
    </span>
  );
}

export function PurchaseKindPill({ kind }: { kind: PurchaseKind }) {
  const t = useTranslations("purchasing.kind");
  return <Badge variant="outline">{t(kind)}</Badge>;
}

/** "3 d tarde": a material order past its expected delivery. */
export function LatePill({ days }: { days: number }) {
  const t = useTranslations("purchasing.latePill");
  return (
    <StatusPill tone="late">{t("days", { days })}</StatusPill>
  );
}

/** A supplier's CAE standing: "Sin CAE" for a material supplier, else apta / pendiente / bloqueada. */
export function SupplierCaePill({ suppliesOnly, status }: { suppliesOnly: boolean; status: CompanyStatus }) {
  const t = useTranslations("purchasing.cae");
  if (suppliesOnly) return <Badge variant="outline">{t("none")}</Badge>;
  return (
    <StatusPill tone={COMPANY_STATUS_TONE[status]}>{t(status)}</StatusPill>
  );
}

const INVOICE_STATE_TONE: Record<PurchaseInvoiceState, StatusTone> = {
  pending: "idle",
  partial: "active",
  overdue: "blocked",
  paid: "done",
  credit: "idle",
};

/** A supplier invoice's state: por pagar, pago parcial, vencida, pagada, or abono. */
export function InvoiceStatePill({ state, className }: { state: PurchaseInvoiceState; className?: string }) {
  const t = useTranslations("purchasing.invoiceState");
  return (
    <StatusPill tone={INVOICE_STATE_TONE[state]} className={className}>{t(state)}</StatusPill>
  );
}

const PROGRESS_TONE: Record<PurchaseProgress, StatusTone> = {
  to_contract: "idle",
  contracted: "active",
  invoiced: "active",
  paid: "done",
};

/** Where a budget line (or a milestone) stands: the four states. */
export function ProgressPill({ progress, className }: { progress: PurchaseProgress; className?: string }) {
  const t = useTranslations("purchasing.progress");
  return (
    <StatusPill tone={PROGRESS_TONE[progress]} className={className}>{t(progress)}</StatusPill>
  );
}
