"use client";

// Container for a request for an offer: its folder (add files; none is ever deleted), the offers received
// (register one, cancel one not approved) and the request's history. Administración, admins and managers write; approving an
// offer is the técnico's, in the project's Compras. The views take props only.

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import type { SupplierQuoteDetail, SupplierQuoteForm } from "@repo/core/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  addQuoteFilesAction,
  cancelOfferAction,
  cancelQuoteAction,
  registerOfferAction,
} from "../../../../actions/supplier-quotes";
import BackLink from "../../../components/BackLink";
import FormError from "../../../components/FormError";
import PageHeader from "../../../components/PageHeader";
import { useConfirm } from "../../../components/useConfirm";
import { useIdempotencyKey } from "../../../components/useIdempotencyKey";
import { offersViewHref, quotesHref } from "../../../projects/[id]/components/purchasing/links";
import {
  OfferCard,
  OfferForm,
  QuoteFiles,
  QuoteHistory,
  QuoteStatusPill,
  type NewOfferValues,
} from "../../../projects/[id]/components/purchasing/QuoteViews";
import QuoteChecks from "./QuoteChecks";

export default function QuoteScreen({
  quote,
  form,
  canRegister,
  today,
}: {
  quote: SupplierQuoteDetail;
  /** The obra's lines and next offer number; null for who doesn't register offers. */
  form: SupplierQuoteForm | null;
  canRegister: boolean;
  today: string;
}) {
  const t = useTranslations("purchasing.quotes.detail");
  const tc = useTranslations("purchasing.quotes.confirm");
  const f = useFormat();
  const router = useRouter();
  const [offering, setOffering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { submit } = useIdempotencyKey();
  const { ask, dialog } = useConfirm("purchasing.errors");
  const fileInput = useRef<HTMLInputElement>(null);
  const offerCodes = new Map(quote.offers.map((o) => [o.id, o.code]));
  const live = quote.offers.some((o) => o.status !== "cancelled");

  /** Opens or closes the offer's form, forgetting the last error. */
  function openForm(open: boolean) {
    setError(null);
    setOffering(open);
  }

  function register(values: NewOfferValues) {
    setError(null);
    startTransition(async () => {
      const { files, notes, ...fields } = values;
      const result = await submit(values, (idempotencyKey) => {
        const data = new FormData();
        data.set("data", JSON.stringify({ ...fields, notes: notes || null, idempotencyKey }));
        for (const file of files) data.append("files", file);
        return registerOfferAction(quote.id, data);
      });
      if (result?.success) {
        setOffering(false);
        router.refresh();
      } else setError(result?.error ?? "generic");
    });
  }

  function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    startTransition(async () => {
      const data = new FormData();
      for (const file of Array.from(files)) data.append("files", file);
      const result = await addQuoteFilesAction(quote.id, data);
      if (fileInput.current) fileInput.current.value = "";
      if (result?.success) router.refresh();
      else setError(result?.error ?? "generic");
    });
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        back={<BackLink href={quotesHref(quote.projectId)} />}
        eyebrow={t("eyebrow", { ref: quote.projectRef })}
        title={`${quote.subjectCode} · ${quote.subject}`}
        status={<QuoteStatusPill status={quote.status} />}
        description={
          <>
            {t("summary", {
              supplier: quote.supplierCode ? `${quote.supplierCode} · ${quote.supplierName}` : quote.supplierName,
              date: f.date(quote.requestedOn),
            })}
            {quote.incompleteDocs && <span className="block text-warn">{t("incomplete")}</span>}
          </>
        }
        actions={
          canRegister &&
          quote.status !== "cancelled" &&
          !live && (
            <Button
              variant="ghost-destructive"
              onClick={() =>
                ask({
                  key: "cancelQuote",
                  t: tc,
                  keep: true,
                  destructive: true,
                  action: () => cancelQuoteAction(quote.id),
                })
              }
            >
              {t("cancelQuote")}
            </Button>
          )
        }
      />

      {/* The offer's form shows its own. */}
      {!offering && <FormError namespace="purchasing.errors" error={error} />}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>{t("offers")}</h2>
          {canRegister && quote.status !== "cancelled" && !offering && form && (
            <Button className="w-full sm:w-auto" onClick={() => openForm(true)}>
              <Plus aria-hidden />
              {t("registerOffer")}
            </Button>
          )}
        </div>
        {offering && form && (
          <OfferForm
            quote={quote}
            form={form}
            today={today}
            pending={pending}
            error={error}
            onSubmit={register}
            onCancel={() => openForm(false)}
          />
        )}
        {quote.offers.length === 0 && !offering && <p className="text-sm text-muted-foreground">{t("noOffers")}</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {quote.offers.map((offer) => (
            <OfferCard
              key={offer.id}
              offer={offer}
              actions={
                <>
                  {offer.status === "received" && (
                    <Link
                      href={offersViewHref(quote.projectId)}
                      className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")}
                    >
                      {t("toApprove")}
                    </Link>
                  )}
                  {canRegister && offer.status === "received" && (
                    <Button
                      variant="ghost-destructive"
                      className="w-full sm:w-auto"
                      onClick={() =>
                        ask({
                          key: "cancelOffer",
                          t: tc,
                          values: { code: offer.code },
                          keep: true,
                          destructive: true,
                          action: () => cancelOfferAction(offer.id),
                        })
                      }
                    >
                      {t("cancelOffer")}
                    </Button>
                  )}
                </>
              }
            />
          ))}
        </div>
        <p className="text-meta text-muted-foreground">{t("approvalHint")}</p>
      </section>

      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>{t("folder")}</h2>
          {canRegister && (
            <label className={cn(buttonVariants({ variant: "outline" }), "w-full cursor-pointer sm:w-auto")}>
              <Plus aria-hidden />
              {t("addFiles")}
              <input
                ref={fileInput}
                type="file"
                multiple
                accept=".pdf,.eml,.msg"
                className="sr-only"
                onChange={(e) => addFiles(e.target.files)}
              />
            </label>
          )}
        </div>
        <QuoteFiles quote={quote} offerCodes={offerCodes} />
      </Card>

      <QuoteChecks checks={quote.checks} canManage={canRegister} />

      <Card className="flex flex-col gap-3">
        <h2>{t("history")}</h2>
        <QuoteHistory events={quote.events} />
      </Card>

      {dialog}
    </div>
  );
}
