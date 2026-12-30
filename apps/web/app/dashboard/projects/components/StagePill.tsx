import { useTranslations } from "next-intl";
import { obraFilterOf, type ObraFilter, type ObraStage } from "@repo/core/contract";
import { StatusPill, type StatusTone } from "@/components/ui/status-pill";

const TONE: Record<Exclude<ObraFilter, "all">, StatusTone> = { not_started: "idle", execution: "active", finished: "done" };

/** Presentational: an obra's stage as a pill, "Etapa 6 · Ejecución de obra"; `short`: just "Etapa 6". */
export default function StagePill({ stage, short = false }: { stage: ObraStage; short?: boolean }) {
  const t = useTranslations("obra.stageLabel");
  const name = useTranslations("obra.stages");
  return (
    <StatusPill tone={TONE[obraFilterOf(stage)]}>
      {short ? t("short", { number: stage }) : t("full", { number: stage, name: name(`${stage}`) })}
    </StatusPill>
  );
}
