"use client";

// Container for Ventas › Contratos: the obras with an accepted revision or a contract. «Generar contrato» only once
// the técnico has marked a revision as accepted; it opens the new contract. The views take props only.

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ContractListItem, SalesContractStatus } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { generateContractAction } from "../../../actions/contracts";
import FormError from "../../components/FormError";
import { touchLink } from "../../components/touch";
import { useVatLabel } from "../../components/vat-basis";
import SalesTabs from "../SalesTabs";

export const contractHref = (contractId: string) => `/dashboard/ventas/contratos/${contractId}`;

type State = "to_generate" | SalesContractStatus | "no_revision";

const BADGE: Record<State, "outline" | "yel" | "good" | "destructive"> = {
  to_generate: "outline",
  pending_signature: "yel",
  signed: "good",
  no_revision: "outline",
};

const stateOf = (item: ContractListItem): State =>
  item.contract ? item.contract.status : item.accepted ? "to_generate" : "no_revision";

export default function ContractsScreen({ items, canWrite }: { items: ContractListItem[]; canWrite: boolean }) {
  const t = useTranslations("sales.contracts");
  const f = useFormat();
  const vat = useVatLabel();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | State>("");
  const words = query.trim().toLowerCase();
  const shown = items.filter(
    (item) =>
      (!status || stateOf(item) === status) &&
      (!words || [item.projectRef, item.address, item.clientName ?? ""].join(" ").toLowerCase().includes(words)),
  );

  function generate(projectId: string) {
    setError(null);
    startTransition(async () => {
      const result = await generateContractAction(projectId);
      if (result?.success && result.contractId) router.push(contractHref(result.contractId));
      else setError(result?.error ?? "generic");
    });
  }

  const action = (item: ContractListItem) =>
    item.contract ? (
      <Link href={contractHref(item.contract.id)} className={cn("font-semibold hover:underline", touchLink)}>
        {t("open")}
      </Link>
    ) : canWrite && item.accepted ? (
      <Button className="w-full sm:w-auto" disabled={pending} onClick={() => generate(item.projectId)}>
        {t("generate")}
      </Button>
    ) : null;

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="min-w-0">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="mt-1.5">{t("title")}</h1>
        <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
      </header>
      <SalesTabs />
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <input
          aria-label={t("search")}
          placeholder={t("search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-9 flex-1 rounded-[10px] border bg-card px-3 text-sm pointer-coarse:min-h-11"
        />
        <select
          aria-label={t("status")}
          value={status}
          onChange={(e) => setStatus(e.target.value as "" | State)}
          className="min-h-9 rounded-[10px] border bg-card px-3 text-sm pointer-coarse:min-h-11"
        >
          <option value="">{t("allStates")}</option>
          {(["to_generate", "pending_signature", "signed"] as const).map((s) => (
            <option key={s} value={s}>
              {t(`state.${s}`)}
            </option>
          ))}
        </select>
      </div>
      <FormError namespace="sales.errors" error={error} />
      <Card className="flex flex-col gap-3">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2.5 md:hidden">
              {shown.map((item) => (
                <li key={item.projectId} className="flex flex-col gap-1.5 rounded-[12px] border p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">{item.projectRef}</span>
                    <Badge variant={BADGE[stateOf(item)]}>{t(`state.${stateOf(item)}`)}</Badge>
                  </div>
                  <span className="text-sm">{item.clientName ?? "—"}</span>
                  <span className="text-meta text-muted-foreground">
                    {item.accepted
                      ? t("revision", {
                          number: String(item.accepted.number).padStart(2, "0"),
                        })
                      : t("noRevision")}
                    {item.accepted && ` · ${vat(f.money(item.accepted.amountCents), "excl")}`}
                  </span>
                  {action(item)}
                </li>
              ))}
            </ul>
            <div className="relative overflow-x-auto max-md:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs tracking-wide text-muted-foreground uppercase">
                    <th className="py-2.5 pr-3 font-semibold">{t("obra")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("client")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("acceptedRevision")}</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">{vat(t("amount"), "excl")}</th>
                    <th className="py-2.5 pr-3 font-semibold">{t("status")}</th>
                    <th className="py-2.5 font-semibold" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((item) => (
                    <tr key={item.projectId} className="border-b align-top">
                      <td className="py-3 pr-3">
                        {item.projectRef}
                        <span className="block text-meta text-muted-foreground">{item.address}</span>
                      </td>
                      <td className="py-3 pr-3">{item.clientName ?? "—"}</td>
                      <td className="py-3 pr-3">
                        {item.accepted ? (
                          <>
                            {t("revision", {
                              number: String(item.accepted.number).padStart(2, "0"),
                            })}
                            <span className="block text-meta text-muted-foreground">
                              {f.date(item.accepted.acceptedOn)}
                            </span>
                          </>
                        ) : (
                          <span className="text-muted-foreground">{t("noRevision")}</span>
                        )}
                      </td>
                      <td className="num py-3 pr-3 text-right">
                        {item.accepted ? f.money(item.accepted.amountCents) : "—"}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={BADGE[stateOf(item)]}>{t(`state.${stateOf(item)}`)}</Badge>
                      </td>
                      <td className="py-3">{action(item)}</td>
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
