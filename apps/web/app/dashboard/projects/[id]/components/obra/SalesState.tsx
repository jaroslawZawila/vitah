"use client";

// Presentational: a hito's place in Ventas, and the técnico's selector («Pendiente» / «Hito alcanzado y facturar»).

import { useTranslations } from "next-intl";
import type { HitoSalesChoice, Hito } from "@repo/core/contract";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { MilestoneStatePill } from "../construction/pills";

/**
 * The técnico's selector while the hito's invoice isn't registered (then, and for anyone else, its pill).
 * `onChange` omitted: read only.
 */
export function SalesStateControl({
  hito,
  onChange,
  pending = false,
  id,
}: {
  hito: Hito;
  onChange?: (state: HitoSalesChoice) => void;
  pending?: boolean;
  id?: string;
}) {
  const t = useTranslations("obra.salesState");
  const open = hito.salesState === "pending" || hito.salesState === "requested";
  if (!onChange || !open) return <MilestoneStatePill state={hito.milestoneState} />;
  return (
    <NativeSelect
      id={id}
      aria-label={t("label", { code: hito.code })}
      value={hito.salesState}
      disabled={pending}
      className="w-full max-w-[250px]"
      onChange={(event) =>
        onChange(event.target.value === "requested" ? "requested" : "pending")
      }
    >
      {/* Not marked yet: «Pendiente», or that its chapters are finished and it waits to be marked. */}
      <NativeSelectOption value="pending">{t(hito.milestoneState === "reached" ? "reached" : "pending")}</NativeSelectOption>
      <NativeSelectOption value="requested">
        {t("requested")}
      </NativeSelectOption>
    </NativeSelect>
  );
}
