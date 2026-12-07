"use client";

// Presentational: requests for an offer and the offers received (Compras › Solicitudes de oferta), the técnico's
// offers by line, and Administración's inbox of approved offers. Data and callbacks come in as props; the
// containers call the server actions.

import Link from "next/link";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Paperclip } from "lucide-react";
import {
  offerCode,
  orderLabel,
  type SupplierOffer,
  type SupplierOfferStatus,
  type SupplierQuoteDetail,
  type SupplierQuoteForm,
  type SupplierQuoteListItem,
  type SupplierQuoteStatus,
} from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldDescription, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import FormError from "../../../../components/FormError";
import { stretchedLink, touchLink } from "../../../../components/touch";
import { parseHundredths } from "../obra/format";
import { OfferWarningsPill } from "./DocumentCheckViews";
import { orderHref, quoteFileUrl, quoteHref } from "./links";

const QUOTE_BADGE: Record<SupplierQuoteStatus, "outline" | "good" | "destructive"> = {
  pending: "outline",
  offer_received: "good",
  cancelled: "destructive",
};

const OFFER_BADGE: Record<SupplierOfferStatus, "outline" | "info" | "destructive"> = {
  received: "outline",
  approved: "info",
  cancelled: "destructive",
};

export function QuoteStatusPill({ status }: { status: SupplierQuoteStatus }) {
  const t = useTranslations("purchasing.quotes.status");
  return <Badge variant={QUOTE_BADGE[status]}>{t(status)}</Badge>;
}

export function OfferStatusPill({ status }: { status: SupplierOfferStatus }) {
  const t = useTranslations("purchasing.quotes.offerStatus");
  return <Badge variant={OFFER_BADGE[status]}>{t(status)}</Badge>;
}

/** "2 PDF · 1 correo", and the incomplete-documents warning. */
function DocCount({ quote }: { quote: Pick<SupplierQuoteListItem, "pdfs" | "emails" | "incompleteDocs"> }) {
  const t = useTranslations("purchasing.quotes");
  return (
    <span className="flex flex-col items-start gap-1">
      <span>{t("docCount", { pdfs: quote.pdfs, emails: quote.emails })}</span>
      {quote.incompleteDocs && <Badge variant="warn">{t("incomplete")}</Badge>}
    </span>
  );
}

/** The requests: a table from 768 px, cards below. */
export function QuoteTable({
  quotes,
  showProject,
  empty,
}: {
  quotes: SupplierQuoteListItem[];
  showProject: boolean;
  empty: string;
}) {
  const t = useTranslations("purchasing.quotes.table");
  const f = useFormat();
  if (quotes.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const offerList = (quote: SupplierQuoteListItem) =>
    quote.offers.length === 0 ? (
      <span className="text-muted-foreground">—</span>
    ) : (
      <span className="flex flex-col gap-0.5">
        {quote.offers.map((offer) => (
          <span key={offer.id} className="num">
            {offer.code} · {f.money(offer.amountCents)}
            {offer.status !== "received" && (
              <span className="ml-1.5 font-sans text-meta text-muted-foreground">({t(`offer.${offer.status}`)})</span>
            )}
          </span>
        ))}
      </span>
    );
  return (
    <>
      <ul className="flex flex-col gap-2.5 md:hidden">
        {quotes.map((quote) => (
          <li key={quote.id} className="relative flex flex-col gap-1.5 rounded-[12px] border bg-card p-3.5">
            <div className="flex items-start justify-between gap-2">
              <Link href={quoteHref(quote.id)} className={cn("font-semibold", stretchedLink)}>
                {quote.subjectCode} · {quote.subject}
              </Link>
              <QuoteStatusPill status={quote.status} />
            </div>
            <span className="text-sm">{quote.supplierName}</span>
            <span className="text-meta text-muted-foreground">
              {showProject ? `${quote.projectRef} · ` : ""}
              {f.date(quote.requestedOn)}
            </span>
            <span className="text-sm">
              <DocCount quote={quote} />
            </span>
            <span className="text-sm">{offerList(quote)}</span>
          </li>
        ))}
      </ul>
      <div className="relative overflow-x-auto max-md:hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs tracking-wide text-muted-foreground uppercase">
              <th className="py-2.5 pr-3 font-semibold">{t("subject")}</th>
              {showProject && <th className="py-2.5 pr-3 font-semibold">{t("project")}</th>}
              <th className="py-2.5 pr-3 font-semibold">{t("supplier")}</th>
              <th className="py-2.5 pr-3 font-semibold">{t("requestedOn")}</th>
              <th className="py-2.5 pr-3 font-semibold">{t("documents")}</th>
              <th className="py-2.5 pr-3 font-semibold">{t("status")}</th>
              <th className="py-2.5 font-semibold">{t("offers")}</th>
            </tr>
          </thead>
          <tbody>
            {quotes.map((quote) => (
              <tr key={quote.id} className="border-b align-top hover:bg-raise">
                <td className="py-3 pr-3">
                  <Link href={quoteHref(quote.id)} className={cn("font-semibold hover:underline", touchLink)}>
                    {quote.subjectCode} · {quote.subject}
                  </Link>
                </td>
                {showProject && <td className="py-3 pr-3">{quote.projectRef}</td>}
                <td className="py-3 pr-3">
                  {quote.supplierName}
                  {quote.supplierCode && (
                    <span className="num ml-1.5 text-meta text-muted-foreground">{quote.supplierCode}</span>
                  )}
                </td>
                <td className="num py-3 pr-3">{f.date(quote.requestedOn)}</td>
                <td className="py-3 pr-3">
                  <DocCount quote={quote} />
                </td>
                <td className="py-3 pr-3">
                  <QuoteStatusPill status={quote.status} />
                </td>
                <td className="py-3">{offerList(quote)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The kinds of a list of files: whether a PDF and an e-mail are among them. */
export function missingKinds(files: File[]): ("pdf" | "email")[] {
  const names = files.map((f) => f.name.toLowerCase());
  const missing: ("pdf" | "email")[] = [];
  if (!names.some((n) => n.endsWith(".pdf"))) missing.push("pdf");
  if (!names.some((n) => n.endsWith(".eml") || n.endsWith(".msg"))) missing.push("email");
  return missing;
}

function FilePicker({ id, files, onChange }: { id: string; files: File[]; onChange: (files: File[]) => void }) {
  const t = useTranslations("purchasing.quotes.form");
  const f = useFormat();
  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        type="file"
        multiple
        accept=".pdf,.eml,.msg,application/pdf,message/rfc822,application/vnd.ms-outlook"
        onChange={(event) => onChange([...files, ...Array.from(event.target.files ?? [])])}
      />
      {files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((file, i) => (
            <li
              key={`${file.name}-${i}`}
              className="flex items-center justify-between gap-2 rounded-[10px] border bg-raise px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate">
                <Paperclip className="mr-1.5 inline size-3.5" aria-hidden />
                {file.name} <span className="text-meta text-muted-foreground">· {f.fileSize(file.size)}</span>
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange(files.filter((_, j) => j !== i))}>
                {t("removeFile")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <FieldDescription>{t("filesHint")}</FieldDescription>
    </div>
  );
}

export type NewQuoteValues = {
  subjectCode: string;
  subject: string;
  subcontractorId: string;
  kind: "material" | "subcontract";
  requestedOn: string;
  notes: string;
  files: File[];
};

/** «+ Nueva solicitud», opened in the list's own screen. Saving without a PDF or an e-mail asks first. */
export function NewQuoteForm({
  suppliers,
  today,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  suppliers: SupplierQuoteForm["suppliers"];
  today: string;
  pending: boolean;
  error?: string | null;
  onSubmit: (values: NewQuoteValues, saveIncomplete: boolean) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("purchasing.quotes.form");
  const [values, setValues] = useState<NewQuoteValues>({
    subjectCode: "",
    subject: "",
    subcontractorId: suppliers[0]?.id ?? "",
    kind: "material",
    requestedOn: today,
    notes: "",
    files: [],
  });
  const [missing, setMissing] = useState<("pdf" | "email")[] | null>(null);
  const set = <K extends keyof NewQuoteValues>(key: K, value: NewQuoteValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const supplier = suppliers.find((s) => s.id === values.subcontractorId);

  function save(event: React.FormEvent) {
    event.preventDefault();
    const gaps = missingKinds(values.files);
    if (gaps.length > 0) setMissing(gaps);
    else onSubmit(values, false);
  }

  return (
    <Card className="flex flex-col gap-4">
      <h2>{t("title")}</h2>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <Label htmlFor="quote-code">{t("subjectCode")}</Label>
            <Input
              id="quote-code"
              value={values.subjectCode}
              maxLength={8}
              onChange={(e) => set("subjectCode", e.target.value.toUpperCase())}
              required
            />
            <FieldDescription>{t("subjectCodeHint")}</FieldDescription>
          </Field>
          <Field>
            <Label htmlFor="quote-subject">{t("subject")}</Label>
            <Input
              id="quote-subject"
              value={values.subject}
              maxLength={200}
              onChange={(e) => set("subject", e.target.value)}
              required
            />
          </Field>
          <Field>
            <Label htmlFor="quote-supplier">{t("supplier")}</Label>
            <NativeSelect
              id="quote-supplier"
              value={values.subcontractorId}
              onChange={(e) => set("subcontractorId", e.target.value)}
              required
            >
              {suppliers.map((s) => (
                <NativeSelectOption key={s.id} value={s.id}>
                  {s.code ? `${s.code} · ${s.name}` : s.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription>{t("supplierHint")}</FieldDescription>
          </Field>
          <Field>
            <Label htmlFor="quote-kind">{t("kind")}</Label>
            <NativeSelect
              id="quote-kind"
              value={values.kind}
              onChange={(e) => set("kind", e.target.value as NewQuoteValues["kind"])}
            >
              <NativeSelectOption value="material">{t("kinds.material")}</NativeSelectOption>
              <NativeSelectOption value="subcontract" disabled={supplier?.suppliesOnly}>
                {t("kinds.subcontract")}
              </NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field>
            <Label htmlFor="quote-date">{t("requestedOn")}</Label>
            <Input
              id="quote-date"
              type="date"
              value={values.requestedOn}
              onChange={(e) => set("requestedOn", e.target.value)}
              required
            />
            <FieldDescription>{t("noAnswerDate")}</FieldDescription>
          </Field>
        </div>
        <Field>
          <Label htmlFor="quote-files">{t("files")}</Label>
          <FilePicker id="quote-files" files={values.files} onChange={(files) => set("files", files)} />
        </Field>
        <Field>
          <Label htmlFor="quote-notes">{t("notes")}</Label>
          <Textarea id="quote-notes" value={values.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>

        {missing && (
          <div
            role="alertdialog"
            aria-labelledby="quote-missing-title"
            className="flex flex-col gap-3 rounded-[12px] border border-warn bg-warn-soft p-4"
          >
            <h3 id="quote-missing-title" className="text-sm font-semibold text-warn">
              {t("missing.title")}
            </h3>
            <p className="text-sm">
              {t("missing.body", {
                what: missing.map((m) => t(`missing.kinds.${m}`)).join(" · "),
              })}
            </p>
            <p className="text-meta text-muted-foreground">{t("missing.flag")}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setMissing(null)}>
                {t("missing.back")}
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() => {
                  setMissing(null);
                  onSubmit(values, true);
                }}
              >
                {t("missing.saveAnyway")}
              </Button>
            </div>
          </div>
        )}

        <FormError namespace="purchasing.errors" error={error} />
        <FormActions>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? t("saving") : t("save")}
          </Button>
        </FormActions>
      </form>
    </Card>
  );
}

export type NewOfferValues = {
  receivedOn: string;
  notes: string;
  lines: { lineageId: string; amountCents: number }[];
  files: File[];
};

/** Registers an offer received: the day, the lines it covers and each one's part; the code is shown before saving. */
export function OfferForm({
  quote,
  form,
  today,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  quote: Pick<SupplierQuoteDetail, "subjectCode" | "supplierCode">;
  form: SupplierQuoteForm;
  today: string;
  pending: boolean;
  error?: string | null;
  onSubmit: (values: NewOfferValues) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("purchasing.quotes.offerForm");
  const f = useFormat();
  const locale = useLocale();
  const [receivedOn, setReceivedOn] = useState(today);
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const supplierNumber = quote.supplierCode ? Number(quote.supplierCode.slice(3)) : null;
  const lines = [...chosen].map((lineageId) => ({
    lineageId,
    amountCents: parseHundredths(amounts[lineageId] ?? "", locale),
  }));
  const total = lines.reduce((sum, l) => sum + (Number.isFinite(l.amountCents) ? l.amountCents : 0), 0);

  function toggle(lineageId: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(lineageId)) next.delete(lineageId);
      else next.add(lineageId);
      return next;
    });
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>{t("title")}</h2>
        <span className="text-sm text-muted-foreground">
          {t("code")}{" "}
          <span className="num font-semibold text-foreground">
            {supplierNumber !== null
              ? offerCode(quote.subjectCode, supplierNumber, form.nextSequence)
              : t("codePending", {
                  sequence: String(form.nextSequence).padStart(3, "0"),
                })}
          </span>
        </span>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit({ receivedOn, notes, lines, files });
        }}
        className="flex flex-col gap-4"
      >
        <Field className="sm:max-w-[240px]">
          <Label htmlFor="offer-date">{t("receivedOn")}</Label>
          <Input
            id="offer-date"
            type="date"
            value={receivedOn}
            onChange={(e) => setReceivedOn(e.target.value)}
            required
          />
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">{t("lines")}</legend>
          <p className="text-meta text-muted-foreground">{t("linesHint")}</p>
          <ul className="flex max-h-[420px] flex-col gap-1.5 overflow-y-auto">
            {form.lines.map((line) => {
              const on = chosen.has(line.lineageId);
              const id = `offer-line-${line.lineageId}`;
              return (
                <li
                  key={line.lineageId}
                  className={cn(
                    "flex flex-wrap items-center gap-3 rounded-[10px] border px-3 py-2",
                    on && "border-primary bg-brand-soft",
                  )}
                >
                  <input
                    id={id}
                    type="checkbox"
                    className="size-5 flex-none"
                    checked={on}
                    onChange={() => toggle(line.lineageId)}
                  />
                  <label htmlFor={id} className="min-w-0 flex-1 text-sm">
                    <span className="num mr-1.5 text-muted-foreground">{line.code}</span>
                    {line.description}
                    <span className="block text-meta text-muted-foreground">
                      {t("cost", { amount: f.money(line.costCents) })}
                      {line.contractedCents > 0 && ` · ${t("contracted", { amount: f.money(line.contractedCents) })}`}
                    </span>
                  </label>
                  {on && (
                    <Input
                      aria-label={t("amountFor", { line: line.code })}
                      className="num w-[150px] text-right"
                      inputMode="decimal"
                      value={amounts[line.lineageId] ?? ""}
                      onChange={(e) =>
                        setAmounts((a) => ({
                          ...a,
                          [line.lineageId]: e.target.value,
                        }))
                      }
                      required
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-sm">
            {t("total")} <span className="num font-semibold">{f.money(total)}</span>{" "}
            <span className="text-meta text-muted-foreground">{t("withoutVat")}</span>
          </p>
        </fieldset>
        <Field>
          <Label htmlFor="offer-files">{t("files")}</Label>
          <FilePicker id="offer-files" files={files} onChange={setFiles} />
        </Field>
        <Field>
          <Label htmlFor="offer-notes">{t("notes")}</Label>
          <Textarea id="offer-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
        <FormError namespace="purchasing.errors" error={error} />
        <FormActions>
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button type="submit" disabled={pending || lines.length === 0}>
            {pending ? t("saving") : t("save")}
          </Button>
        </FormActions>
      </form>
    </Card>
  );
}

/** One offer: its code, supplier, amount and lines; `actions` are the container's buttons. */
export function OfferCard({
  offer,
  actions,
  showSubject = false,
}: {
  offer: SupplierOffer;
  actions?: React.ReactNode;
  showSubject?: boolean;
}) {
  const t = useTranslations("purchasing.quotes.offer");
  const f = useFormat();
  return (
    <Card className={cn("flex flex-col gap-3", offer.status === "approved" && "border-info")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="num font-semibold">{offer.code}</span>
          <p className="text-sm">
            {offer.supplierName}
            {showSubject && <span className="text-muted-foreground"> · {offer.subject}</span>}
          </p>
          <p className="text-meta text-muted-foreground">{t("received", { date: f.date(offer.receivedOn) })}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <OfferStatusPill status={offer.status} />
          <OfferWarningsPill offer={offer} />
          <span className="num text-sm font-semibold">{f.money(offer.amountCents)}</span>
          <span className="text-meta text-muted-foreground">{t("withoutVat")}</span>
        </div>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {offer.lines.map((line) => (
          <li key={line.lineageId} className="flex justify-between gap-3 border-t pt-1.5">
            <span className="min-w-0">
              <span className="num mr-1.5 text-muted-foreground">{line.code ?? line.chapterCode}</span>
              {line.description ?? t("lineGone")}
              {line.costCents !== null && (
                <span className="block text-meta text-muted-foreground">
                  {t("cost", { amount: f.money(line.costCents) })}
                </span>
              )}
            </span>
            <span className="num flex-none">{f.money(line.amountCents)}</span>
          </li>
        ))}
      </ul>
      {offer.status === "approved" && (
        <p className="text-meta text-muted-foreground">
          {t("approvedBy", {
            name: offer.approvedBy ?? "—",
            date: offer.approvedAt ? f.dateTime(offer.approvedAt) : "—",
          })}
          {offer.order && (
            <>
              {" · "}
              <Link
                href={orderHref(offer.projectId, offer.order.id)}
                className={cn("font-semibold text-foreground hover:underline", touchLink)}
              >
                {orderLabel(offer.order.number)}
              </Link>
            </>
          )}
        </p>
      )}
      {offer.notes && <p className="text-meta whitespace-pre-line text-muted-foreground">{offer.notes}</p>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </Card>
  );
}

/** The request's folder: every PDF and e-mail, to download; none is ever deleted. */
export function QuoteFiles({ quote, offerCodes }: { quote: SupplierQuoteDetail; offerCodes: Map<string, string> }) {
  const t = useTranslations("purchasing.quotes.files");
  const f = useFormat();
  if (quote.files.length === 0) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {quote.files.map((file) => (
        <li
          key={file.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border bg-raise px-3 py-2 text-sm"
        >
          <a href={quoteFileUrl(quote.id, file.id)} className={cn("min-w-0 font-semibold hover:underline", touchLink)}>
            {file.filename}
          </a>
          <span className="text-meta text-muted-foreground">
            {t(`kinds.${file.kind}`)}
            {file.offerId && offerCodes.has(file.offerId) ? ` · ${offerCodes.get(file.offerId)}` : ""} ·{" "}
            {f.fileSize(file.sizeBytes)} · {f.dateTime(file.uploadedAt)}
            {file.uploadedBy ? ` · ${file.uploadedBy}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The request's history, newest first. */
export function QuoteHistory({ events }: { events: SupplierQuoteDetail["events"] }) {
  const t = useTranslations("purchasing.quotes.history");
  const f = useFormat();
  if (events.length === 0) return null;
  return (
    <ol className="flex flex-col gap-1.5 text-sm">
      {events.map((event) => (
        <li key={event.id} className="flex flex-wrap gap-x-2">
          <span className="num text-meta text-muted-foreground">{f.dateTime(event.at)}</span>
          <span>
            {t.has(event.action) ? t(event.action, { code: String(event.detail.code ?? "") }) : event.action}
            {event.by ? ` · ${event.by}` : ""}
            {event.note ? ` · ${event.note}` : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Administración's inbox in Pedidos: the offers the técnico approved, and where their order is. */
export function ApprovedOffersCard({ offers }: { offers: (SupplierOffer & { projectRef: string })[] }) {
  const t = useTranslations("purchasing.quotes.inbox");
  const ts = useTranslations("purchasing.status");
  const f = useFormat();
  const waiting = offers.filter((o) => o.order?.status === "pending").length;
  if (offers.length === 0) return null;
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>{t("title")}</h2>
        <span className="text-meta text-muted-foreground">{t("waiting", { count: waiting })}</span>
      </div>
      <ul className="flex flex-col divide-y">
        {offers.map((offer) => (
          <li
            key={offer.id}
            className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm"
          >
            <span className="min-w-0">
              <span className="num font-semibold">{offer.code}</span>
              <span className="text-muted-foreground">
                {" · "}
                {offer.projectRef} · {offer.supplierName}
              </span>
              <span className="block text-meta text-muted-foreground">
                {offer.lines
                  .map((l) => l.chapterCode)
                  .filter((c, i, all) => all.indexOf(c) === i)
                  .join(", ")}{" "}
                ·{" "}
                {t("approved", {
                  date: offer.approvedAt ? f.date(offer.approvedAt) : "—",
                  name: offer.approvedBy ?? "—",
                })}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <span className="num">{f.money(offer.amountCents)}</span>
              {offer.order ? (
                <Link
                  href={orderHref(offer.projectId, offer.order.id)}
                  className={cn("font-semibold hover:underline", touchLink)}
                >
                  {offer.order.status === "pending" ? t("pending") : ts(offer.order.status)}
                </Link>
              ) : (
                <Badge variant="outline">{t("noOrder")}</Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted-foreground">{t("hint")}</p>
    </Card>
  );
}
