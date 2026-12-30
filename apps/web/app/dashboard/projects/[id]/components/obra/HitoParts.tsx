"use client";

// Presentational parts of a hito's page (P-Hito). They take data and
// callbacks only; HitoScreen wires them to the server actions.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import {
  HITO_SALES_STATES,
  MAX_DOCUMENT_BYTES,
  type Hito,
  type HitoPayment,
  type HitoSalesChoice,
  type HitoSalesState,
  type NewHitoPaymentInput,
} from "@repo/core/contract";
import { Button } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { Field, FieldDescription, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import FormError from "../../../../components/FormError";
import { cardHead, muted, textLink } from "./classes";
import { useObraFormat } from "./format";
import Stepper from "./Stepper";
import { touchLink } from "../../../../components/touch";
import { useVatLabel } from "../../../../components/vat-basis";
import { SalesStateControl } from "./SalesState";

/** The hito's way to collection, by its states' names: pending (or reached, not invoiced) → to invoice → invoiced → collected. */
export function HitoSteps({ hito }: { hito: Hito }) {
  const t = useTranslations("obra.hito");
  const ts = useTranslations("obra.salesState");
  const f = useObraFormat();
  const at = HITO_SALES_STATES.indexOf(hito.salesState);
  const name = { pending: hito.milestoneState === "reached" ? "reached" : "pending", requested: "requested", invoiced: "invoiced", paid: "collected" } as const;
  const meta: Partial<Record<HitoSalesState, string | null>> = {
    requested: hito.invoiceRequestedAt && f.date(hito.invoiceRequestedAt),
    invoiced: hito.invoicedOn && f.date(hito.invoicedOn),
    paid: hito.paidOn ? f.date(hito.paidOn) : hito.dueOn && t("stepDue", { date: f.date(hito.dueOn) }),
  };
  return (
    <section className={cardVariants()}>
      <Stepper
        label={t("stepsLabel")}
        steps={HITO_SALES_STATES.map((step, index) => ({
          key: step,
          label: ts(name[step]),
          meta: meta[step] ?? undefined,
          // Collected is the end of it: nothing left to wait for.
          state: index < at || hito.salesState === "paid" ? "done" : index === at ? "current" : "todo",
        }))}
      />
    </section>
  );
}

/** The hito's invoice: its PDF as a download row with its number, day and amount with VAT, or a note that it isn't there yet. */
export function InvoiceCard({
  hito,
  href,
  onUpload,
  onRemove,
}: {
  hito: Hito;
  /** The invoice's PDF, once it has one. */
  href: string;
  /** Omitted for read-only users. */
  onUpload?: () => void;
  onRemove?: () => void;
}) {
  const t = useTranslations("obra.hito");
  const f = useObraFormat();
  return (
    <section className={cardVariants()}>
      <div className={cn(cardHead, "items-center")}>
        <h2>{t("invoiceTitle")}</h2>
        {onUpload && !hito.invoicedOn && (
          <Button type="button" variant="outline" size="sm" onClick={onUpload}>
            {t("uploadInvoice")}
          </Button>
        )}
      </div>
      {hito.dueOn && <span className={muted}>{t("dueNote", { date: f.date(hito.dueOn) })}</span>}
      {hito.invoicedOn ? (
        // On a phone the buttons wrap under the file rather than squeeze its name.
        <div className="flex flex-wrap items-center gap-3 border-b py-2.5 text-sm last:border-b-0 sm:grid sm:grid-flow-col sm:auto-cols-auto sm:grid-cols-[auto_minmax(0,1fr)]">
          <span
            className="grid h-[42px] w-9 place-items-center rounded-sm border bg-raise text-xs font-semibold text-brand-ink"
            aria-hidden
          >
            PDF
          </span>
          <div className="flex min-w-0 flex-[1_1_160px] flex-col gap-0.5">
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className={cn("font-medium text-info [overflow-wrap:anywhere] hover:underline", touchLink)}
            >
              {t("invoiceFile", { code: hito.code })}
            </a>
            <span className="text-meta text-muted-foreground">
              {hito.invoiceNumber && `${t("invoiceNumbered", { number: hito.invoiceNumber })} · `}
              {t("invoiceIssued", { date: f.date(hito.invoicedOn), amount: f.money(hito.totalCents) })}
            </span>
          </div>
          {onUpload && (
            <Button type="button" variant="ghost" size="sm" onClick={onUpload}>
              {t("replace")}
            </Button>
          )}
          {onRemove && (
            <Button type="button" variant="ghost-destructive" size="sm" onClick={onRemove}>
              {t("remove")}
            </Button>
          )}
        </div>
      ) : (
        <span className={muted}>{t("noInvoice")}</span>
      )}
    </section>
  );
}

/** Upload the invoice (shown in a modal). */
export function InvoiceForm({
  action,
  pending,
  error,
  onCancel,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  error?: string;
  onCancel: () => void;
}) {
  const t = useTranslations("obra.hito");
  const [tooLarge, setTooLarge] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Field>
        <Label htmlFor="hito-file">{t("file")}</Label>
        <Input
          id="hito-file"
          name="file"
          type="file"
          accept="application/pdf"
          required
          onChange={(event) => setTooLarge((event.target.files?.[0]?.size ?? 0) > MAX_DOCUMENT_BYTES)}
        />
        <FieldDescription>{t("fileHint")}</FieldDescription>
      </Field>
      <Field>
        <Label htmlFor="hito-date">{t("invoiceDate")}</Label>
        {/* Left empty: today. */}
        <Input id="hito-date" name="date" type="date" />
      </Field>
      <Field>
        <Label htmlFor="hito-number">{t("invoiceNumber")}</Label>
        <Input id="hito-number" name="number" maxLength={40} />
        <FieldDescription>{t("invoiceNumberHint")}</FieldDescription>
      </Field>
      <FormError namespace="obra.errors" error={tooLarge ? "file_too_large" : error} />
      <FormActions>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={pending || tooLarge}>
          {pending ? t("uploading") : t("upload")}
        </Button>
      </FormActions>
    </form>
  );
}

/** What has been collected of the hito, each collection with its proof (a voided one struck out), and the form for one more. */
export function PaymentsCard({
  hito,
  payments,
  today,
  proofUrl,
  onAdd,
  onCancel,
  pending,
}: {
  hito: Hito;
  /** Every payment registered, cancelled ones too, the oldest first. */
  payments: HitoPayment[];
  /** Today in Spain: a payment is never dated after it. */
  today: string;
  proofUrl: (payment: HitoPayment) => string;
  /** Omitted for read-only users: the payment's fields, its proof, and what to do once recorded. */
  onAdd?: (fields: NewHitoPaymentInput, proof: File | null, done: () => void) => void;
  onCancel?: (payment: HitoPayment) => void;
  pending: boolean;
}) {
  const t = useTranslations("obra.hito");
  const f = useObraFormat();
  const vat = useVatLabel();
  const [adding, setAdding] = useState(false);
  const canAdd = onAdd && hito.balanceCents > 0;
  return (
    <section id="payment" className={cn(cardVariants(), "gap-3")}>
      <div className={cardHead}>
        <span className="eyebrow">{t("paymentsTitle")}</span>
        {hito.paidOn && <span className="text-sm font-semibold text-good">{t("paidInFull", { date: f.date(hito.paidOn) })}</span>}
      </div>
      <dl className="m-0 grid grid-cols-2 gap-2 text-sm">
        <div className="flex flex-col">
          <dt className={muted}>{vat(t("collected"))}</dt>
          <dd className="num m-0 font-semibold">{f.money(hito.collectedCents)}</dd>
        </div>
        <div className="flex flex-col">
          <dt className={muted}>{vat(t("balance"))}</dt>
          <dd className={cn("num m-0 font-semibold", hito.balanceCents > 0 && hito.invoicedOn && "text-warn")}>
            {f.money(hito.balanceCents)}
          </dd>
        </div>
      </dl>
      {payments.length === 0 ? (
        <p className={muted}>{t("noPayments")}</p>
      ) : (
        <ul className="m-0 list-none p-0" aria-label={t("paymentsTitle")}>
          {payments.map((payment) => (
            <li key={payment.id} className="flex flex-col gap-1 border-b py-2.5 text-sm last:border-b-0">
              <span className={cn("flex flex-wrap items-baseline justify-between gap-2", payment.cancelledAt && "text-muted-foreground line-through")}>
                <span className="num">{f.date(payment.paidOn)}</span>
                <span className="num font-semibold">{f.money(payment.amountCents)}</span>
              </span>
              {payment.note && <span className={muted}>{payment.note}</span>}
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {payment.proof && (
                  <a href={proofUrl(payment)} download className={cn(textLink, touchLink)}>
                    {t("proof")}
                  </a>
                )}
                {payment.cancelledAt ? (
                  <span className={muted}>{t("paymentCancelledBy", { name: payment.cancelledBy ?? "—" })}</span>
                ) : (
                  onCancel && (
                    <Button type="button" variant="ghost-destructive" size="sm" onClick={() => onCancel(payment)} disabled={pending}>
                      {t("cancelPayment")}
                    </Button>
                  )
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canAdd && !adding && (
        <Button type="button" className="w-fit" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          {t("registerPayment")}
        </Button>
      )}
      {canAdd && adding && (
        <form
          className="flex flex-col gap-3 border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const amount = String(data.get("amount") ?? "").trim();
            // From the input itself: what a form's FormData holds of a file differs between browsers and jsdom.
            const file = (event.currentTarget.elements.namedItem("file") as HTMLInputElement | null)?.files?.[0];
            onAdd(
              {
                paidOn: String(data.get("paidOn")),
                // Left empty: what is still to collect, which core defaults to. Not a number: -1, which core refuses
                // (JSON would turn NaN into null, the default).
                amountCents: amount ? (Number.isFinite(f.hundredths(amount)) ? f.hundredths(amount) : -1) : "",
                note: String(data.get("note") ?? ""),
              },
              file && file.size > 0 ? file : null,
              () => setAdding(false),
            );
          }}
        >
          <span className="text-sm font-semibold">{t("addPayment")}</span>
          <Field>
            <Label htmlFor="paid-on">{t("paidOn")}</Label>
            <Input id="paid-on" name="paidOn" type="date" required max={today} autoFocus />
          </Field>
          <Field>
            <Label htmlFor="paid-amount">{t("paidAmount")}</Label>
            <Input id="paid-amount" name="amount" inputMode="decimal" defaultValue={f.decimal(hito.balanceCents / 100)} />
            <FieldDescription>{t("paidAmountHint")}</FieldDescription>
          </Field>
          <Field>
            <Label htmlFor="paid-note">{t("paymentNote")}</Label>
            <Input id="paid-note" name="note" maxLength={500} />
          </Field>
          <Field>
            <Label htmlFor="paid-proof">{t("proofFile")}</Label>
            <Input id="paid-proof" name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
            <FieldDescription>{t("proofHint", { mb: MAX_DOCUMENT_BYTES / 1024 / 1024 })}</FieldDescription>
          </Field>
          <FormActions>
            <Button type="button" variant="outline" onClick={() => setAdding(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {t("registerPayment")}
            </Button>
          </FormActions>
        </form>
      )}
    </section>
  );
}

/** The hito in Ventas: its state, and the técnico's selector (admins, managers) while its invoice isn't registered. */
export function SalesCard({
  hito,
  onSalesState,
  pending,
}: {
  hito: Hito;
  onSalesState?: (state: HitoSalesChoice) => void;
  pending: boolean;
}) {
  const t = useTranslations("obra.hito");
  const f = useObraFormat();
  return (
    <section className={cn(cardVariants(), "gap-2.5")} aria-labelledby="hito-sales-title">
      <span id="hito-sales-title" className="eyebrow">
        {t("salesTitle")}
      </span>
      <SalesStateControl id="hito-sales-state" hito={hito} pending={pending} onChange={onSalesState} />
      <span className={muted}>
        {hito.salesState === "requested" && hito.invoiceRequestedAt
          ? t("salesRequested", { date: f.date(hito.invoiceRequestedAt) })
          : hito.salesState === "pending"
            ? t(onSalesState ? "salesPendingHint" : "salesPendingReadOnly")
            : t("salesLocked")}
      </span>
    </section>
  );
}
