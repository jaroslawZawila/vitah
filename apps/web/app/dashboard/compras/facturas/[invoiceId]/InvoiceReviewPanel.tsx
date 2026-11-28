"use client";

// Container for an invoice's review by the responsable de Compras, apart from its payment: Pendiente de revisión ·
// Aprobada · Con incidencia. Only an approved invoice goes into a remittance.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { PurchaseInvoiceApproval } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { reviewInvoiceAction } from "../../../../actions/remittances";
import FormError from "../../../components/FormError";

export const APPROVAL_BADGE: Record<PurchaseInvoiceApproval, "yel" | "good" | "destructive"> = {
  pending_review: "yel",
  approved: "good",
  incident: "destructive",
};

export default function InvoiceReviewPanel({
  invoiceId,
  status,
  canReview,
}: {
  invoiceId: string;
  status: PurchaseInvoiceApproval;
  canReview: boolean;
}) {
  const t = useTranslations("remittances.review");
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function decide(decision: "approve" | "incident" | "reopen") {
    setError(null);
    startTransition(async () => {
      const result = await reviewInvoiceAction(invoiceId, {
        decision,
        note: note.trim() || null,
      });
      if (result?.success) {
        setNote("");
        router.refresh();
      } else setError(result?.error ?? "generic");
    });
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>{t("title")}</h2>
        <Badge variant={APPROVAL_BADGE[status]}>{t(`status.${status}`)}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{t("question")}</p>
      {canReview && (
        <div className="flex flex-col gap-3">
          {status !== "approved" && (
            <Field>
              <Label htmlFor="review-note">{t("note")}</Label>
              <Textarea id="review-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          <FormError namespace="purchasing.errors" error={error} />
          <div className="flex flex-col gap-2 sm:flex-row">
            {status !== "approved" && (
              <Button disabled={pending} onClick={() => decide("approve")}>
                {t("approve")}
              </Button>
            )}
            {status !== "incident" && (
              <Button variant="outline" disabled={pending} onClick={() => decide("incident")}>
                {t("incident")}
              </Button>
            )}
            {status !== "pending_review" && (
              <Button variant="ghost" disabled={pending} onClick={() => decide("reopen")}>
                {t("reopen")}
              </Button>
            )}
          </div>
        </div>
      )}
      <p className="text-meta text-muted-foreground">{t("hint")}</p>
    </Card>
  );
}
