"use client";

// Container for a new SEPA remittance: tick approved invoices of any obra (each for what it owes now), the day to
// execute it and the account to charge, then generate the file. Invoices that can't go in say why. Preparing it
// pays nothing.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { RemittanceForm } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { createRemittanceAction } from "../../../../actions/remittances";
import FormError from "../../../components/FormError";
import { useVatLabel } from "../../../components/vat-basis";
import { REMITTANCES_LIST_HREF as REMITTANCES_HREF } from "../../../projects/[id]/components/purchasing/links";
import { useIdempotencyKey } from "../../../components/useIdempotencyKey";

export default function NewRemittanceScreen({ form }: { form: RemittanceForm }) {
  const t = useTranslations("remittances.list.form");
  const f = useFormat();
  const vat = useVatLabel();
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [requestedOn, setRequestedOn] = useState(form.today);
  const [debtorName, setDebtorName] = useState("");
  const [debtorIban, setDebtorIban] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const key = useIdempotencyKey();
  const total = form.invoices.filter((i) => picked.has(i.invoiceId)).reduce((sum, i) => sum + i.owedCents, 0);

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function generate(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      // A double click or a retry prepares one remittance.
      const input = { invoiceIds: [...picked], requestedOn, debtorName, debtorIban };
      const result = await key.submit(input, (idempotencyKey) => createRemittanceAction({ ...input, idempotencyKey }));
      if (result?.success && result.remittanceId) router.push(`${REMITTANCES_HREF}/${result.remittanceId}`);
      else setError(result?.error ?? "generic");
    });
  }

  return (
    <form onSubmit={generate} className="flex flex-col gap-[18px]">
      <header className="min-w-0">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="mt-1.5">{t("title")}</h1>
        <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
      </header>
      <Card className="flex flex-col gap-2">
        {form.invoices.length === 0 && <p className="text-sm text-muted-foreground">{t("none")}</p>}
        <ul className="flex flex-col gap-1.5">
          {form.invoices.map((invoice) => {
            const id = `rem-${invoice.invoiceId}`;
            return (
              <li
                key={invoice.invoiceId}
                className={cn(
                  "flex flex-wrap items-center gap-3 rounded-[10px] border px-3 py-2",
                  picked.has(invoice.invoiceId) && "border-primary bg-brand-soft",
                )}
              >
                <input
                  id={id}
                  type="checkbox"
                  className="size-5 flex-none"
                  disabled={invoice.blocked !== null}
                  checked={picked.has(invoice.invoiceId)}
                  onChange={() => toggle(invoice.invoiceId)}
                />
                <label htmlFor={id} className="min-w-0 flex-1 text-sm">
                  <span className="font-semibold">{invoice.number}</span> · {invoice.supplierName}
                  <span className="block text-meta text-muted-foreground">
                    {invoice.projectRef} · {t("due", { date: f.date(invoice.dueOn) })}
                    {invoice.account && ` · ${invoice.account.iban}`}
                  </span>
                </label>
                <span className="flex flex-col items-end gap-1">
                  <span className="num text-sm">{f.money(invoice.owedCents)}</span>
                  {invoice.blocked && (
                    <Badge variant={invoice.blocked === "in_remittance" ? "outline" : "warn"}>
                      {t(`blocked.${invoice.blocked}`)}
                    </Badge>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field>
            <Label htmlFor="rem-date">{t("requestedOn")}</Label>
            <Input
              id="rem-date"
              type="date"
              value={requestedOn}
              onChange={(e) => setRequestedOn(e.target.value)}
              required
            />
          </Field>
          <Field>
            <Label htmlFor="rem-name">{t("debtorName")}</Label>
            <Input
              id="rem-name"
              value={debtorName}
              maxLength={140}
              onChange={(e) => setDebtorName(e.target.value)}
              required
            />
          </Field>
          <Field>
            <Label htmlFor="rem-iban">{t("debtorIban")}</Label>
            <Input id="rem-iban" value={debtorIban} onChange={(e) => setDebtorIban(e.target.value)} required />
          </Field>
        </div>
        <p className="text-sm">
          {vat(t("total", { count: picked.size }), "incl")}: <span className="num font-semibold">{f.money(total)}</span>
        </p>
        <FormError namespace="purchasing.errors" error={error} />
        <Button type="submit" className="w-full sm:w-fit" disabled={pending || picked.size === 0}>
          {pending ? t("generating") : t("generate")}
        </Button>
        <p className="text-meta text-muted-foreground">{t("hint")}</p>
      </Card>
    </form>
  );
}
