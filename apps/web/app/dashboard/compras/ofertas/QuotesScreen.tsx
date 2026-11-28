"use client";

// Container for Compras › Solicitudes de oferta: the obra picked on top, its requests, and «+ Nueva solicitud»
// opened in the same screen (Administración, admins). The views take props only.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import type { SupplierQuoteForm, SupplierQuoteListItem } from "@repo/core/contract";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { createQuoteAction } from "../../../actions/supplier-quotes";
import { useIdempotencyKey } from "../../components/useIdempotencyKey";
import ObraPicker from "../../projects/components/ObraPicker";
import type { ObraOption } from "../../projects/components/obra-options";
import { quoteHref, quotesHref } from "../../projects/[id]/components/purchasing/links";
import { NewQuoteForm, QuoteTable, type NewQuoteValues } from "../../projects/[id]/components/purchasing/QuoteViews";

export default function QuotesScreen({
  projectId,
  options,
  quotes,
  suppliers,
  canRegister,
  today,
}: {
  projectId: string | null;
  options: ObraOption[];
  quotes: SupplierQuoteListItem[];
  /** The suppliers to ask, once an obra is picked. */
  suppliers: SupplierQuoteForm["suppliers"] | null;
  canRegister: boolean;
  today: string;
}) {
  const t = useTranslations("purchasing.quotes.page");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { submit } = useIdempotencyKey();

  function create(values: NewQuoteValues, saveIncomplete: boolean) {
    if (!projectId) return;
    setError(null);
    startTransition(async () => {
      const { files, notes, ...fields } = values;
      const result = await submit({ ...values, saveIncomplete }, (idempotencyKey) => {
        const data = new FormData();
        data.set(
          "data",
          JSON.stringify({
            ...fields,
            notes: notes || null,
            saveIncomplete,
            idempotencyKey,
          }),
        );
        for (const file of files) data.append("files", file);
        return createQuoteAction(projectId, data);
      });
      if (result?.success && result.quoteId) router.push(quoteHref(result.quoteId));
      else setError(result?.error ?? "generic");
    });
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <span className="eyebrow">{t("eyebrow")}</span>
          <h1 className="mt-1.5">{t("title")}</h1>
          <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
        </div>
        {canRegister && !open && (
          <Button className="w-full sm:w-auto" disabled={!projectId || !suppliers} onClick={() => setOpen(true)}>
            <Plus aria-hidden />
            {t("new")}
          </Button>
        )}
      </header>
      <ObraPicker options={options} currentId={projectId ?? ""} onSelect={(id) => router.push(quotesHref(id))} />
      {canRegister && !projectId && <p className="text-meta text-muted-foreground">{t("pickObra")}</p>}
      {open && projectId && suppliers ? (
        <NewQuoteForm
          suppliers={suppliers}
          today={today}
          pending={pending}
          error={error}
          onSubmit={create}
          onCancel={() => setOpen(false)}
        />
      ) : (
        <Card>
          <QuoteTable quotes={quotes} showProject={!projectId} empty={t("none")} />
        </Card>
      )}
      <p className="max-w-[860px] text-meta text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
