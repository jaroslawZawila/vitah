"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { OBRA_STAGES, STAGE_HITOS, type ProjectObra } from "@repo/core/contract";
import { Button } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useObraFormat } from "./format";
import Stepper, { type Step } from "./Stepper";

/** A stage in the phone's bar. */
const BAR: Record<Step["state"], string> = { done: "bg-primary", current: "bg-primary/50", todo: "bg-border" };

/** Presentational: the 8 stages of the process, with what each rests on. On a phone, where it is until they are asked for. */
export default function ObraStages({
  obra,
  onSetStage,
}: {
  obra: ProjectObra;
  /** Omitted for users who can't change the stage. */
  onSetStage?: (stage: number) => void;
}) {
  const t = useTranslations("obra");
  const f = useObraFormat();
  const stagesId = useId();
  // Below `md` only: from there up they always show.
  const [open, setOpen] = useState(false);
  const total = OBRA_STAGES.length;

  const stateOf = (stage: number): Step["state"] => (stage < obra.stage ? "done" : stage === obra.stage ? "current" : "todo");

  /** What a stage rests on: the accepted budget, the works' start, or its hito's payment. */
  function meta(stage: (typeof OBRA_STAGES)[number]) {
    if (stage === 3 && obra.budget) {
      return t("stageMeta.budget", { number: obra.budget.number, total: f.money(obra.budget.totalCents) });
    }
    // The works' actual start once Avance has one, else the planned one.
    const worksFrom = obra.stageEvidence[6] ?? obra.term?.startDate;
    if (stage === 6 && worksFrom) return t("stageMeta.from", { date: f.date(worksFrom) });
    const hito = obra.hitos.find((h) => h.code === STAGE_HITOS[stage]);
    if (hito?.paidOn) return t("stageMeta.paid", { code: hito.code, date: f.date(hito.paidOn) });
    return t(`stageHints.${stage}`);
  }

  // The stage moves up on its own with the evidence: say since when, and what moves it next
  // (not when that is already in, the stage having been set back by hand).
  const since = obra.stageEvidence[obra.stage];
  const next = OBRA_STAGES.find((stage) => stage === obra.stage + 1 && !obra.stageEvidence[stage]);
  const auto = [
    since && t("stageAuto.since", { date: f.date(since), evidence: t(`stageAuto.evidence.${obra.stage}`) }),
    next && t("stageAuto.next", { name: t(`stages.${next}`), evidence: t(`stageAuto.evidence.${next}`) }),
  ].filter(Boolean);

  return (
    <section className={cardVariants()}>
      <div className="flex items-center justify-between gap-3">
        <span className="eyebrow">{t("process")}</span>
        <span className="text-meta text-muted-foreground md:hidden">{t("stageOf", { number: obra.stage, total })}</span>
      </div>
      <div className="flex flex-col gap-2.5 md:hidden">
        <div aria-hidden className="grid grid-flow-col gap-1">
          {OBRA_STAGES.map((stage) => (
            <span
              key={stage}
              className={cn("h-1.5 rounded-full", BAR[stateOf(stage)])}
            />
          ))}
        </div>
        {!open && <p className="text-sm font-semibold">{t(`stages.${obra.stage}`)}</p>}
        <Button type="button" variant="outline" aria-expanded={open} aria-controls={stagesId} onClick={() => setOpen(!open)}>
          {open ? t("hideStages") : t("showStages", { total })}
          <ChevronDown aria-hidden className={cn("transition-transform", open && "rotate-180")} />
        </Button>
      </div>
      <div id={stagesId} className={cn("flex flex-col gap-3.5", !open && "max-md:hidden")}>
        <Stepper
          label={t("process")}
          steps={OBRA_STAGES.map((stage) => {
            const name = t(`stages.${stage}`);
            return {
              key: String(stage),
              label: `${stage} · ${name}`,
              meta: meta(stage),
              state: stateOf(stage),
              onSelect: onSetStage && stage !== obra.stage ? () => onSetStage(stage) : undefined,
              selectLabel: t("setStage", { number: stage, name }),
            };
          })}
        />
        {auto.length > 0 && <p className="text-meta text-muted-foreground">{auto.join(" · ")}</p>}
      </div>
    </section>
  );
}
