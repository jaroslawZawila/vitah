"use client";

import { useTranslations } from "next-intl";
import type { ProjectPurchases } from "@repo/core/contract";
import { useVatLabel } from "../../../../components/vat-basis";
import Kpi from "../obra/Kpi";
import { deviationTone } from "../construction/format";
import { usePurchaseFormat } from "./format";

/** The deviation over the closed lines (contracted − cost: an overrun is positive), or why there is none yet. */
export function DeviationKpi({ summary }: { summary: Pick<ProjectPurchases["summary"], "deviationCents" | "deviationBp" | "closedLines"> }) {
  const t = useTranslations("purchasing.kpis");
  const f = usePurchaseFormat();
  const vat = useVatLabel();
  const { deviationCents, deviationBp, closedLines } = summary;
  return (
    <Kpi
        label={vat(t("deviation"), "excl")}
        value={
          <span className={deviationTone(deviationCents)}>
            {deviationCents === null ? "—" : f.signedMoney(deviationCents)}
          </span>
        }
        hints={[
          deviationCents === null || deviationBp === null
            ? t("noneClosed")
            : t(deviationCents > 0 ? "overrunHint" : "savingHint", { pct: f.share(Math.abs(deviationBp)), count: closedLines }),
        ]}
      />
  );
}

