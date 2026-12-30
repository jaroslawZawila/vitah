import { useTranslations } from "next-intl";
import { isGenerating, type BudgetState } from "@repo/core/contract";
import { StatusPill } from "@/components/ui/status-pill";
import RevisionPill from "../../[id]/components/budget/RevisionPill";

/** Presentational: an obra's budget as a pill: its newest revision, else the AI at work or none. */
export default function BudgetPill({ item }: { item: BudgetState }) {
  const t = useTranslations("budgetsOverview.pill");
  if (item.revision) return <RevisionPill number={item.revision.number} status={item.revision.status} />;
  return isGenerating(item) ? <StatusPill tone="active">{t("generating")}</StatusPill> : <StatusPill tone="idle">{t("none")}</StatusPill>;
}
