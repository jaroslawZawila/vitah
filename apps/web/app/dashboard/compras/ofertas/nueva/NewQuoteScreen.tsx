"use client";

// Container for Compras › Nueva solicitud de oferta (Administración, admins): the obra picked on top, then the
// request's form; saved, its page opens. Reached from Compras' one list. The views take props only.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SupplierQuoteForm } from "@repo/core/contract";
import { createQuoteAction } from "../../../../actions/supplier-quotes";
import BackLink from "../../../components/BackLink";
import { useIdempotencyKey } from "../../../components/useIdempotencyKey";
import ObraPicker from "../../../projects/components/ObraPicker";
import type { ObraOption } from "../../../projects/components/obra-options";
import { companyFlowHref, newQuoteHref, quoteHref } from "../../../projects/[id]/components/purchasing/links";
import { NewQuoteForm, type NewQuoteValues } from "../../../projects/[id]/components/purchasing/QuoteViews";

export default function NewQuoteScreen({
  projectId,
  options,
  suppliers,
  chapters,
  today,
}: {
  projectId: string | null;
  options: ObraOption[];
  /** The suppliers to ask, once an obra is picked. */
  suppliers: SupplierQuoteForm["suppliers"] | null;
  /** The budget chapters a request can be for. */
  chapters: SupplierQuoteForm["chapters"];
  today: string;
}) {
  const t = useTranslations("purchasing.flow.newQuotePage");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { submit } = useIdempotencyKey();
  const back = companyFlowHref(projectId ?? undefined);

  function create(values: NewQuoteValues, saveIncomplete: boolean) {
    if (!projectId) return;
    setError(null);
    startTransition(async () => {
      const { files, notes, ...fields } = values;
      const result = await submit({ ...values, saveIncomplete, projectId }, (idempotencyKey) => {
        const data = new FormData();
        data.set("data", JSON.stringify({ ...fields, notes: notes || null, saveIncomplete, idempotencyKey }));
        for (const file of files) data.append("files", file);
        return createQuoteAction(projectId, data);
      });
      if (result?.success && result.quoteId) router.push(quoteHref(result.quoteId));
      else setError(result?.error ?? "generic");
    });
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <BackLink href={back} />
      <header className="min-w-0">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="mt-1.5">{t("title")}</h1>
        <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t("description")}</p>
      </header>
      <ObraPicker options={options} currentId={projectId ?? ""} onSelect={(id) => router.replace(newQuoteHref(id))} />
      {projectId && suppliers ? (
        <NewQuoteForm
          suppliers={suppliers}
          chapters={chapters}
          today={today}
          pending={pending}
          error={error}
          onSubmit={create}
          onCancel={() => router.push(back)}
        />
      ) : (
        <p className="text-meta text-muted-foreground">{t("pickObra")}</p>
      )}
    </div>
  );
}
