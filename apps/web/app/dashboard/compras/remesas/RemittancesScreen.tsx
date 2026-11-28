"use client";

// Compras › Remesas: the SEPA transfer files prepared for the bank, and how many transfers still wait for the bank's
// result. Read-only here; «Nueva remesa» opens the form.

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import type { RemittanceListItem } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { touchLink } from "../../components/touch";
import { useVatLabel } from "../../components/vat-basis";
import { REMITTANCES_LIST_HREF as REMITTANCES_HREF } from "../../projects/[id]/components/purchasing/links";

export default function RemittancesScreen({
  remittances,
  canWrite,
}: {
  remittances: RemittanceListItem[];
  canWrite: boolean;
}) {
  const t = useTranslations("remittances.list");
  const f = useFormat();
  const vat = useVatLabel();
  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <span className="eyebrow">{t("eyebrow")}</span>
          <h1 className="mt-1.5">{t("title")}</h1>
          <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
        </div>
        {canWrite && (
          <Link href={`${REMITTANCES_HREF}/nueva`} className={cn(buttonVariants(), "w-full sm:w-auto")}>
            <Plus aria-hidden />
            {t("new")}
          </Link>
        )}
      </header>
      <Card className="flex flex-col gap-2">
        {remittances.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {remittances.map((r) => (
              <li
                key={r.id}
                className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm"
              >
                <span className="min-w-0">
                  <Link
                    href={`${REMITTANCES_HREF}/${r.id}`}
                    className={cn("num font-semibold hover:underline", touchLink)}
                  >
                    {r.label}
                  </Link>
                  <span className="block text-meta text-muted-foreground">
                    {t("meta", {
                      date: f.date(r.createdAt),
                      requested: f.date(r.requestedOn),
                      count: r.lines,
                      name: r.createdBy ?? "—",
                    })}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="num">{f.money(r.amountCents)}</span>
                  <Badge variant={r.pending > 0 ? "yel" : "good"}>
                    {r.pending > 0 ? t("pending", { count: r.pending }) : t("done")}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-meta text-muted-foreground">{vat(t("hint"), "incl")}</p>
      </Card>
    </div>
  );
}
