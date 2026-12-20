"use client";

// Presentational: a hito's place in Ventas, and the técnico's selector («Pendiente» / «Hito alcanzado y facturar»).

import { useTranslations } from "next-intl";
import type { HitoSalesChoice, Hito, HitoSalesState } from "@repo/core/contract";
import type { VariantProps } from "class-variance-authority";
import { Badge, type badgeVariants } from "@/components/ui/badge";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

type Variant = VariantProps<typeof badgeVariants>["variant"];

const TONE: Record<HitoSalesState, Variant> = {
  pending: "outline",
  requested: "yel",
  invoiced: "info",
  paid: "good",
};

/** The hito's Ventas state as a pill. */
export function SalesStatePill({ state }: { state: HitoSalesState }) {
  const t = useTranslations("obra.salesState");
  return (
    <Badge variant={TONE[state]} className="whitespace-normal">
      {t(state)}
    </Badge>
  );
}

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
  if (!onChange || !open) return <SalesStatePill state={hito.salesState} />;
  return (
    <NativeSelect
      id={id}
      aria-label={t("label", { code: hito.code })}
      value={hito.salesState}
      disabled={pending}
      className="w-full max-w-[230px]"
      onChange={(event) =>
        onChange(event.target.value === "requested" ? "requested" : "pending")
      }
    >
      <NativeSelectOption value="pending">{t("pending")}</NativeSelectOption>
      <NativeSelectOption value="requested">
        {t("requested")}
      </NativeSelectOption>
    </NativeSelect>
  );
}
