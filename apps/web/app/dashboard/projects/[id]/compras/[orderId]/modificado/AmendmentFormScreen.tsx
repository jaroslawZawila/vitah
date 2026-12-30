"use client";

// Container for recording an order's modificado: the only part of it that
// knows about server actions. The views in ../../../components/purchasing
// take props only.

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { orderLabel, type PurchaseForm, type PurchaseOrderDetail } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { amendPurchaseAction } from "../../../../../../actions/purchasing";
import BackLink from "../../../../../components/BackLink";
import { useIdempotencyKey } from "../../../../../components/useIdempotencyKey";
import { formWithFile } from "../../../../../compras/components/invoice-draft";
import PageHeader from "../../../../../components/PageHeader";
import { useObraFormat } from "../../../components/obra/format";
import { conceptAndLinesComplete, linesInput, orderDraftFrom } from "../../../components/purchasing/draft";
import { orderHref } from "../../../components/purchasing/links";
import { AmendmentForm, type AmendmentDraft } from "../../../components/purchasing/OrderAmendmentViews";

export default function AmendmentFormScreen({
  projectId,
  form,
  order,
}: {
  projectId: string;
  /** The order form on this order (`editing`): its lines and the contract's. */
  form: PurchaseForm;
  order: PurchaseOrderDetail;
}) {
  const t = useTranslations("purchasing.amendments.form");
  const f = useObraFormat();
  const router = useRouter();
  const number = (order.amendments[0]?.number ?? 0) + 1;
  const [draft, setDraft] = useState<AmendmentDraft>(() => {
    const { chapter, lines } = orderDraftFrom(form.editing!, form, f);
    return { concept: "", signedOn: form.today, chapter, lines, file: null };
  });
  const [error, setError] = useState<string | null>(null);
  const [documentFailed, setDocumentFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  // A modificado sent twice (a double click, a retry) is recorded once, with one number.
  const createKey = useIdempotencyKey();
  const parse = f.hundredths;
  const back = orderHref(projectId, order.id);

  function save() {
    setError(null);
    if (!conceptAndLinesComplete({ description: draft.concept, lines: draft.lines }, parse)) return setError("amendment_incomplete");
    const data = {
      concept: draft.concept.trim(),
      signedOn: draft.signedOn || null,
      // Core puts the number it gives the modificado in place of {n}.
      ...(draft.file ? { documentTitle: t("documentName", { number: "{n}" }) } : {}),
      lines: linesInput(draft, parse),
    };
    startTransition(async () => {
      const state = await createKey.submit({ data, file: draft.file }, (idempotencyKey) =>
        amendPurchaseAction(projectId, order.id, formWithFile({ ...data, idempotencyKey }, draft.file)),
      );
      if (!state?.success) return setError(state?.error ?? "generic");
      if (state.documentFailed) return setDocumentFailed(true);
      router.push(back);
    });
  }

  return (
    <div className="flex flex-col gap-[18px] pb-4">
      <PageHeader
        back={<BackLink href={back} />}
        eyebrow={orderLabel(order.number)}
        title={t("title", { number })}
        description={t("intro")}
      />
      {documentFailed ? (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">
          <p className="m-0 font-semibold">{t("documentFailed", { number })}</p>
          <Link className={buttonVariants({ variant: "outline", size: "sm", className: "w-fit" })} href={back}>
            {t("goToOrder")}
          </Link>
        </div>
      ) : (
        <AmendmentForm
          form={form}
          draft={draft}
          parse={parse}
          number={number}
          beforeCents={order.amountCents}
          pending={pending}
          error={error}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          onSave={save}
          cancelHref={back}
        />
      )}
    </div>
  );
}
