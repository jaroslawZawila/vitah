"use client";

// Gerencia › Remesas: the SEPA transfer files prepared for the bank, and how many transfers still wait for the bank's
// result. Read-only here; «Nueva remesa» opens the form.

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import type { RemittanceListItem } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import PageHeader from "../../components/PageHeader";
import { touchLink } from "../../components/touch";
import { useVatLabel } from "../../components/vat-basis";
import { NEW_REMITTANCE_HREF, remittanceHref } from "../../projects/[id]/components/purchasing/links";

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
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canWrite && (
            <Link href={NEW_REMITTANCE_HREF} className={cn(buttonVariants(), "max-sm:w-full")}>
              <Plus aria-hidden />
              {t("new")}
            </Link>
          )
        }
      />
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
                    href={remittanceHref(r.id)}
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
                  <StatusPill tone={r.pending > 0 ? "attention" : "done"}>
                    {r.pending > 0 ? t("pending", { count: r.pending }) : t("done")}
                  </StatusPill>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-meta text-muted-foreground">{vat(t("hint"))}</p>
      </Card>
    </div>
  );
}
