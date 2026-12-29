"use client";

// Ventas › Facturas y cobros (container: the only part that calls server actions). Every obra's hitos the técnico
// marked «Hito alcanzado y facturar» without an invoice, the oldest first: each row opens its hito's page, where Administración registers the invoice (number, date, PDF) and the payments. Above them, the
// hitos the técnico put back to «Pendiente», until Administración marks each seen. The obra picker shows one obra's
// hitos and payments instead (`?obra=`).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Hito, InvoiceableHito, ProjectObra, WithdrawnInvoiceRequest } from "@repo/core/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, cardVariants } from "@/components/ui/card";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { markWithdrawalSeenAction } from "../../../actions/sales";
import FormError from "../../components/FormError";
import { stretchedLink, touchLink } from "../../components/touch";
import ObraPicker from "../../projects/components/ObraPicker";
import type { ObraOption } from "../../projects/components/obra-options";
import HitoTable, { HitoCards } from "../../projects/[id]/components/obra/HitoTable";
import { SalesStatePill } from "../../projects/[id]/components/obra/SalesState";
import { useObraAction } from "../../projects/[id]/components/obra/useObraAction";

const hitoHref = (hito: Pick<InvoiceableHito, "projectId" | "hitoId">) =>
  `/dashboard/projects/${hito.projectId}/payments/${hito.hitoId}`;

export default function InvoiceableScreen({
  hitos,
  withdrawn,
  canMarkSeen,
  canBill,
  options,
  obra,
}: {
  hitos: InvoiceableHito[];
  withdrawn: WithdrawnInvoiceRequest[];
  /** Administración's roles mark a correction seen. */
  canMarkSeen: boolean;
  /** Registers invoices and payments: «Tramitar factura» on each hito, else «Ver hito». */
  canBill: boolean;
  options: ObraOption[];
  /** The obra picked (`?obra=`): its hitos and payments instead of the list. */
  obra: { id: string; data: ProjectObra } | null;
}) {
  const t = useTranslations("sales.invoiceable");
  const router = useRouter();
  const { state, pending, run } = useObraAction();
  return (
    <div className="flex flex-col gap-[18px]">
      <header className="min-w-0">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="mt-1.5">{t("title")}</h1>
        <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
      </header>
      <ObraPicker
        options={options}
        currentId={obra?.id ?? ""}
        onSelect={(id) => router.push(`/dashboard/ventas/facturas?obra=${encodeURIComponent(id)}`)}
      />
      {obra ? (
        <ObraSales obra={obra} />
      ) : (
        <>
          <FormError namespace="obra.errors" error={state?.error} />
          {withdrawn.length > 0 && (
            <Withdrawn
              requests={withdrawn}
              pending={pending}
              onSeen={canMarkSeen ? (request) => run(() => markWithdrawalSeenAction(request.requestId)) : undefined}
            />
          )}
          <ToInvoice hitos={hitos} canBill={canBill} />
        </>
      )}
    </div>
  );
}

/** One obra's hitos as its Ventas tab shows them, read only, with the way to the tab. */
function ObraSales({ obra }: { obra: { id: string; data: ProjectObra } }) {
  const t = useTranslations("sales.invoiceable");
  const views = {
    hitos: obra.data.hitos,
    totalCents: obra.data.budget?.totalCents ?? 0,
    hitoHref: (hito: Hito) => hitoHref({ projectId: obra.id, hitoId: hito.id }),
    invoiceHref: (hito: Hito) => `/api/v1/projects/${obra.id}/hitos/${hito.id}/files/invoice`,
    withVat: true,
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/dashboard/ventas/facturas" className={cn("text-sm font-medium text-info hover:underline", touchLink)}>
          {t("allObras")}
        </Link>
        <Link href={`/dashboard/projects/${obra.id}/payments`} className={cn("text-sm font-medium text-info hover:underline", touchLink)}>
          {t("openTab")} →
        </Link>
      </div>
      {obra.data.hitos.length === 0 ? (
        <Card>
          <p className="text-sm text-muted-foreground">{t("noHitos")}</p>
        </Card>
      ) : (
        <>
          <section className={cn(cardVariants(), "max-md:hidden")}>
            <HitoTable {...views} />
          </section>
          <HitoCards className="md:hidden" {...views} />
        </>
      )}
    </>
  );
}

/** The hitos the técnico put back to «Pendiente»: off the list; each shows until Administración marks it seen. */
function Withdrawn({
  requests,
  onSeen,
  pending,
}: {
  requests: WithdrawnInvoiceRequest[];
  onSeen?: (request: WithdrawnInvoiceRequest) => void;
  pending: boolean;
}) {
  const t = useTranslations("sales.invoiceable");
  const f = useFormat();
  return (
    <section className={cn(cardVariants(), "gap-2.5 border-warn/40")} aria-labelledby="withdrawn-title">
      <h2 id="withdrawn-title" className="text-lg">
        {t("withdrawnTitle", { count: requests.length })}
      </h2>
      <p className="text-meta text-muted-foreground">{t("withdrawnHint")}</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {requests.map((request) => (
          <li key={request.requestId} className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 text-sm last:border-b-0">
            <span className="min-w-0">
              <Link href={hitoHref(request)} className={cn("font-semibold hover:underline", touchLink)}>
                {request.projectRef} · {request.code} {request.name}
              </Link>
              <span className="block text-meta text-muted-foreground">
                {t("withdrawnOn", { date: f.date(request.withdrawnAt), name: request.withdrawnBy ?? "—" })}
              </span>
            </span>
            {onSeen && (
              <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => onSeen(request)}>
                {t("seen")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every obra's hitos to invoice, the oldest first: the whole row (or card) opens the page where each is invoiced. */
function ToInvoice({ hitos, canBill }: { hitos: InvoiceableHito[]; canBill: boolean }) {
  const t = useTranslations("sales.invoiceable");
  const f = useFormat();
  const total = hitos.reduce((sum, h) => sum + h.amountCents, 0);
  const how = (hito: InvoiceableHito) =>
    t(`source.${hito.source}`, { date: f.date(hito.reachedAt), name: hito.requestedBy ?? "—" });
  const action = t(canBill ? "process" : "view");
  // The row's or card's own link covers it: this is what says so, not a second stop for the keyboard.
  const cue = (
    <span aria-hidden className={cn(buttonVariants({ variant: canBill ? "default" : "outline", size: "sm" }), "w-fit")}>
      {action}
    </span>
  );
  return (
    <>
      <Card className="flex flex-col gap-1">
        <span className="eyebrow">{t("count", { count: hitos.length })}</span>
        <span className="num text-2xl font-semibold">{f.money(total)}</span>
      </Card>
      <Card className="flex flex-col gap-3">
        {hitos.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2.5 md:hidden">
              {hitos.map((hito) => (
                <li key={hito.requestId} className="relative flex flex-col gap-1 rounded-[12px] border p-3.5">
                  <Link href={hitoHref(hito)} title={action} className={cn("font-semibold", stretchedLink)}>
                    {hito.projectRef} · {hito.code} {hito.name}
                  </Link>
                  <span className="text-sm">{hito.clientName ?? "—"}</span>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <SalesStatePill state="requested" />
                    <span className="num text-sm">{f.money(hito.amountCents)}</span>
                  </span>
                  <span className="text-meta text-muted-foreground">{how(hito)}</span>
                  {cue}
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
                    <th className="py-2.5 pr-3 text-right font-semibold">{t("amount")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("metOn")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("state")}</th>
                    <th className="py-2.5">
                      <span className="sr-only">{t("action")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {hitos.map((hito) => (
                    <tr key={hito.requestId} className="relative border-b align-top hover:bg-raise">
                      <td className="py-3 pr-3">
                        {hito.projectRef}
                        <span className="block text-meta text-muted-foreground">{hito.address}</span>
                      </td>
                      <td className="py-3 pr-3">{hito.clientName ?? "—"}</td>
                      <td className="py-3 pr-3">
                        <Link href={hitoHref(hito)} title={action} className={cn("font-semibold hover:underline", stretchedLink)}>
                          {hito.code} · {hito.name}
                        </Link>
                      </td>
                      <td className="num py-3 pr-3 text-right">{f.money(hito.amountCents)}</td>
                      <td className="py-3 pr-3 text-meta text-muted-foreground">{how(hito)}</td>
                      <td className="py-3 pr-3">
                        <SalesStatePill state="requested" />
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">{cue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="text-meta text-muted-foreground">{t("footnote")}</p>
      </Card>
    </>
  );
}
