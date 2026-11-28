"use client";

// Ventas › Facturas y cobros: every obra's hitos «Hito cumplido» without an invoice, the oldest first. Read-only:
// each opens its hito's page, where Administración registers the invoice (number, date, PDF) and the payments.

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { InvoiceableHito } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { stretchedLink, touchLink } from "../../components/touch";
import { useVatLabel } from "../../components/vat-basis";
import SalesTabs from "../SalesTabs";

const hitoHref = (hito: InvoiceableHito) => `/dashboard/projects/${hito.projectId}/payments/${hito.hitoId}`;

export default function InvoiceableScreen({ hitos }: { hitos: InvoiceableHito[] }) {
  const t = useTranslations("sales.invoiceable");
  const f = useFormat();
  const vat = useVatLabel();
  const total = hitos.reduce((sum, h) => sum + h.amountCents, 0);
  return (
    <div className="flex flex-col gap-[18px]">
      <header className="min-w-0">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="mt-1.5">{t("title")}</h1>
        <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
      </header>
      <SalesTabs />
      <Card className="flex flex-col gap-1">
        <span className="eyebrow">{vat(t("count", { count: hitos.length }), "excl")}</span>
        <span className="num text-2xl font-semibold">{f.money(total)}</span>
      </Card>
      <Card className="flex flex-col gap-3">
        {hitos.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2.5 md:hidden">
              {hitos.map((hito) => (
                <li key={hito.hitoId} className="relative flex flex-col gap-1 rounded-[12px] border p-3.5">
                  <Link href={hitoHref(hito)} className={cn("font-semibold", stretchedLink)}>
                    {hito.projectRef} · {hito.code} {hito.name}
                  </Link>
                  <span className="text-sm">{hito.clientName ?? "—"}</span>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="yel">{t("met")}</Badge>
                    <span className="num text-sm">{f.money(hito.amountCents)}</span>
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {t("since", { date: f.date(hito.reachedAt) })}
                  </span>
                </li>
              ))}
            </ul>
            <div className="relative overflow-x-auto max-md:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs tracking-wide text-muted-foreground uppercase">
                    <th className="py-2.5 pr-3 font-semibold">{t("obra")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("client")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("hito")}</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">{vat(t("amount"), "excl")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("metOn")}</th>
                    <th className="py-2.5 font-semibold">{t("state")}</th>
                  </tr>
                </thead>
                <tbody>
                  {hitos.map((hito) => (
                    <tr key={hito.hitoId} className="border-b align-top hover:bg-raise">
                      <td className="py-3 pr-3">
                        {hito.projectRef}
                        <span className="block text-meta text-muted-foreground">{hito.address}</span>
                      </td>
                      <td className="py-3 pr-3">{hito.clientName ?? "—"}</td>
                      <td className="py-3 pr-3">
                        <Link href={hitoHref(hito)} className={cn("font-semibold hover:underline", touchLink)}>
                          {hito.code} · {hito.name}
                        </Link>
                      </td>
                      <td className="num py-3 pr-3 text-right">{f.money(hito.amountCents)}</td>
                      <td className="num py-3 pr-3">{f.date(hito.reachedAt)}</td>
                      <td className="py-3">
                        <Badge variant="yel">{t("met")}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="text-meta text-muted-foreground">{t("footnote")}</p>
      </Card>
    </div>
  );
}
