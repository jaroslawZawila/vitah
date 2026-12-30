"use client";

import { useTranslations } from "next-intl";
import type { ChapterState, IssueKind, IssueStatus, MilestoneState } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";

// Presentational: the Obra tab's status pills and source labels.

const CHAPTER_TONE: Record<ChapterState, StatusTone> = { pending: "idle", in_progress: "active", finished: "done" };

/** A hito waits for someone while it is reached (the técnico) or to be invoiced (Administración). */
const MILESTONE_TONE: Record<MilestoneState, StatusTone> = {
  pending: "idle",
  reached: "attention",
  requested: "attention",
  invoiced: "active",
  collected: "done",
};

const ISSUE_STATUS_TONE: Record<IssueStatus, StatusTone> = { pending: "idle", review: "active", resolved: "done" };

export function ChapterStatePill({ state }: { state: ChapterState }) {
  const t = useTranslations("construction.chapterState");
  return (
    <StatusPill tone={CHAPTER_TONE[state]}>{t(state)}</StatusPill>
  );
}

/** A hito's state, by the same names wherever it shows: Obra, Ventas and its own page. */
export function MilestoneStatePill({ state }: { state: MilestoneState }) {
  const t = useTranslations("obra.salesState");
  return (
    <StatusPill tone={MILESTONE_TONE[state]} className="whitespace-normal">{t(state)}</StatusPill>
  );
}

export function IssueKindPill({ kind }: { kind: IssueKind }) {
  const t = useTranslations("construction.issueKind");
  return <Badge variant={kind === "issue" ? "warn" : "info"}>{t(kind)}</Badge>;
}

export function IssueStatusPill({ status }: { status: IssueStatus }) {
  const t = useTranslations("construction.issueStatus");
  return (
    <StatusPill tone={ISSUE_STATUS_TONE[status]}>{t(status)}</StatusPill>
  );
}

/** Marks a simulated figure: a planned date while the project has no Planning baseline. */
export function MockBadge() {
  const t = useTranslations("construction.sources");
  return (
    <Badge variant="outline" className="px-1.5 py-0 text-xs tracking-[0.04em] uppercase" title={t("mockHint")}>
      {t("mock")}
    </Badge>
  );
}

/** Marks a figure that comes from a module that exists (where it used to be simulated). */
export function LiveBadge() {
  const t = useTranslations("construction.sources");
  return (
    <Badge variant="good" className="px-2 py-0 text-xs" title={t("liveHint")}>
      {t("live")}
    </Badge>
  );
}

/** A module a figure comes from, in bold; `mock` adds the "Simulado" badge so it isn't mistaken for real data. */
export function Source({ name, mock = false }: { name: string; mock?: boolean }) {
  return (
    <>
      <b className="font-semibold text-foreground/80">{name}</b>
      {mock && <MockBadge />}
    </>
  );
}

/** Where figures come from: "Plan: **Planificación** [Simulado]" (compose with `Source`). */
export function SourceLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground", className)}>
      {children}
    </span>
  );
}
