"use client";

// Container for one remittance: its XML to import in the bank, and its transfers. Each pending transfer is confirmed
// once the bank executed it (that records the invoice's payment, with the day, amount and the bank's proof) or
// marked rejected; until then the invoice is not paid.

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { RemittanceDetail, RemittanceLine } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { resolveTransferAction } from "../../../../actions/remittances";
import FormError from "../../../components/FormError";
import { touchLink } from "../../../components/touch";
import { parseHundredths } from "../../../projects/[id]/components/obra/format";
import { invoiceHref, REMITTANCES_LIST_HREF } from "../../../projects/[id]/components/purchasing/links";
import BackLink from "../../../components/BackLink";

const STATUS_BADGE = {
  pending: "yel",
  executed: "good",
  rejected: "destructive",
} as const;

export default function RemittanceScreen({
  remittance,
  canWrite,
}: {
  remittance: RemittanceDetail;
  canWrite: boolean;
}) {
  const t = useTranslations("remittances.list.detail");
  const f = useFormat();
  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-col gap-1.5">
        <BackLink href={REMITTANCES_LIST_HREF} />
        <h1 className="num">{remittance.label}</h1>
        <p className="text-sm text-muted-foreground">
          {t("summary", {
            date: f.date(remittance.requestedOn),
            name: remittance.debtorName,
            iban: remittance.debtorIban,
            amount: f.money(remittance.amountCents),
          })}
        </p>
        {canWrite && (
          <a
            href={`/api/v1/purchases/remittances/${remittance.id}/file`}
            className={cn("w-fit text-sm font-semibold text-brand-ink hover:underline", touchLink)}
          >
            {t("download")}
          </a>
        )}
      </header>
      <p className="max-w-[760px] text-sm">{t("notPaid")}</p>
      <div className="flex flex-col gap-3">
        {remittance.transfers.map((line) => (
          <Transfer key={line.id} line={line} canWrite={canWrite} />
        ))}
      </div>
    </div>
  );
}

function Transfer({ line, canWrite }: { line: RemittanceLine; canWrite: boolean }) {
  const t = useTranslations("remittances.list.detail");
  const f = useFormat();
  const locale = useLocale();
  const router = useRouter();
  const [paidOn, setPaidOn] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function resolve(result: "executed" | "rejected") {
    setError(null);
    startTransition(async () => {
      const data = new FormData();
      data.set(
        "data",
        JSON.stringify({
          result,
          paidOn: paidOn || undefined,
          amountCents: amount.trim() ? parseHundredths(amount, locale) : undefined,
          note: note.trim() || null,
        }),
      );
      if (file) data.set("file", file);
      const answer = await resolveTransferAction(line.id, data);
      if (answer?.success) router.refresh();
      else setError(answer?.error ?? "generic");
    });
  }

  return (
    <Card className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 text-sm">
          <span className="font-semibold">{line.creditorName}</span>
          <span className="num block text-meta text-muted-foreground">{line.iban}</span>
          <Link href={invoiceHref(line.invoiceId)} className={cn("text-meta hover:underline", touchLink)}>
            {line.concept}
          </Link>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="num font-semibold">{f.money(line.amountCents)}</span>
          <Badge variant={STATUS_BADGE[line.status]}>{t(`status.${line.status}`)}</Badge>
        </div>
      </div>
      {line.status !== "pending" && (
        <p className="text-meta text-muted-foreground">
          {t("resolved", {
            name: line.resolvedBy ?? "—",
            date: line.resolvedAt ? f.dateTime(line.resolvedAt) : "—",
          })}
          {line.resultNote ? ` · ${line.resultNote}` : ""}
        </p>
      )}
      {canWrite && line.status === "pending" && (
        <div className="flex flex-col gap-2 border-t pt-2.5">
          <div className="grid gap-2 sm:grid-cols-4">
            <Input type="date" aria-label={t("paidOn")} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            <Input
              aria-label={t("amount")}
              placeholder={t("amountPlaceholder")}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Input
              type="file"
              aria-label={t("proof")}
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <Input
              aria-label={t("note")}
              placeholder={t("note")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <FormError namespace="purchasing.errors" error={error} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button disabled={pending} onClick={() => resolve("executed")}>
              {t("executed")}
            </Button>
            <Button variant="outline" disabled={pending} onClick={() => resolve("rejected")}>
              {t("rejected")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
