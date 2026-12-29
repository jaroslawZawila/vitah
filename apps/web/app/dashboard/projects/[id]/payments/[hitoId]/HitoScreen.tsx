"use client";

// Container for a hito (P-Hito): the only part that knows about server
// actions. The views in ../../components/obra take props only.

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import type { HitoSalesChoice, Hito, HitoEvent, HitoFileKind, HitoPayment, NewHitoPaymentInput } from "@repo/core/contract";
import {
  addHitoPaymentAction,
  cancelHitoPaymentAction,
  removeHitoFileAction,
  setHitoSalesStateAction,
  updateHitoAction,
  uploadHitoFileAction,
} from "../../../../../actions/obra";
import { Button } from "@/components/ui/button";
import type { ObraState } from "../../../../../actions/run";
import FormError from "../../../../components/FormError";
import { useConfirm, type ConfirmRequest } from "../../../../components/useConfirm";
import Modal from "../../components/Modal";
import FieldsForm from "../../components/obra/FieldsForm";
import { useObraFormat } from "../../components/obra/format";
import {
  HitoSteps,
  InvoiceCard,
  InvoiceForm,
  PaymentsCard,
  SalesCard,
} from "../../components/obra/HitoParts";
import { HitoHistory } from "../../components/obra/HitoHistory";
import { useObraAction } from "../../components/obra/useObraAction";
import TabHeader from "../../components/TabHeader";
import BackLink from "../../../../components/BackLink";
import { useIdempotencyKey } from "../../../../components/useIdempotencyKey";
import { formWithFile } from "../../../../compras/components/invoice-draft";

type Dialog = "edit" | "invoice";

/** A payment hito: its invoice, its state in Ventas, the payments and their history. */
export default function HitoScreen({
  projectId,
  projectRef,
  hito,
  payments,
  events,
  today,
  canManage,
  canBill = canManage,
}: {
  projectId: string;
  projectRef: string;
  hito: Hito;
  /** Every payment registered on it, cancelled ones too, the oldest first. */
  payments: HitoPayment[];
  /** What was registered, corrected and cancelled on the hito, newest first. */
  events: HitoEvent[];
  /** Today in Spain. */
  today: string;
  canManage: boolean;
  /** Issues the invoice and records the payments: the técnico's roles and Administración. */
  canBill?: boolean;
}) {
  const t = useTranslations("obra.hito");
  const f = useObraFormat();
  const { state, pending, run, reset } = useObraAction();
  const paymentKey = useIdempotencyKey();
  const confirm = useConfirm("obra.errors");
  const [dialog, setDialogState] = useState<Dialog | null>(null);
  const close = () => setDialogState(null);
  /** Opens a dialog on a clean slate: no error from an earlier action. */
  const setDialog = (next: Dialog) => {
    reset();
    setDialogState(next);
  };
  const eventFileUrl = (kind: HitoFileKind, eventId: string, previous = false) =>
    `/api/v1/projects/${projectId}/hitos/${hito.id}/files/${kind}?eventId=${encodeURIComponent(eventId)}${previous ? "&previous=1" : ""}`;
  /** Staff-only callbacks: undefined for viewers, so the views stay read-only. */
  const editor = <T,>(fn: T) => (canManage ? fn : undefined);
  /** The invoice and the payment: Administración records them too. */
  const biller = <T,>(fn: T) => (canBill ? fn : undefined);
  /** Asks first; the dialog runs `action` and shows its error. */
  const ask = (key: string, values: Record<string, string>, action: ConfirmRequest["action"]) => {
    reset();
    confirm.ask({
      t,
      key,
      values,
      destructive: true,
      action,
    });
  };
  const removeInvoice = biller(() =>
    ask("removeDialog.invoice", { code: hito.code }, () => removeHitoFileAction(projectId, hito.id, "invoice")),
  );

  const titles: Record<Dialog, string> = {
    edit: t("editTitle"),
    invoice: t("uploadInvoice"),
  };

  return (
    <div className="flex flex-col gap-5">
      <BackLink href={`/dashboard/projects/${projectId}/payments`} />
      <TabHeader
        projectRef={t("label", { ref: projectRef, code: hito.code, pct: f.share(hito.pctBp) })}
        title={hito.name}
        summary={t("summary", { moment: hito.billingMoment, amount: f.money(hito.amountCents) })}
        action={
          canManage && (
            <Button type="button" variant="outline" onClick={() => setDialog("edit")}>
              {t("edit")}
            </Button>
          )
        }
      />
      <FormError namespace="obra.errors" error={state?.error} />
      <HitoSteps hito={hito} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <InvoiceCard
            hito={hito}
            href={`/api/v1/projects/${projectId}/hitos/${hito.id}/files/invoice`}
            onUpload={biller(() => setDialog("invoice"))}
            onRemove={removeInvoice}
          />
          <HitoHistory events={events} fileUrl={eventFileUrl} />
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          <SalesCard
            hito={hito}
            pending={pending}
            onSalesState={editor((next: HitoSalesChoice) => run(() => setHitoSalesStateAction(projectId, hito.id, { state: next })))}
          />
          <PaymentsCard
            hito={hito}
            payments={payments}
            today={today}
            proofUrl={(payment) => `/api/v1/projects/${projectId}/hitos/${hito.id}/payments/${payment.id}/proof`}
            pending={pending || confirm.pending}
            onAdd={biller((fields: NewHitoPaymentInput, proof: File | null, done: () => void) =>
              run(
                () =>
                  // With the form's idempotency key: the payment sent twice is recorded once.
                  paymentKey.submit({ fields, proof }, (idempotencyKey) =>
                    addHitoPaymentAction(projectId, hito.id, formWithFile({ ...fields, idempotencyKey }, proof)),
                  ),
                done,
              ),
            )}
            onCancel={biller((payment: HitoPayment) =>
              ask(
                "cancelPaymentDialog",
                { code: hito.code, amount: f.money(payment.amountCents), date: f.date(payment.paidOn) },
                () => cancelHitoPaymentAction(projectId, hito.id, payment.id),
              ),
            )}
          />
        </aside>
      </div>
      {confirm.dialog}

      {dialog && (
        <Modal open onOpenChange={(isOpen) => !isOpen && close()} title={titles[dialog]}>
          {dialog === "invoice" && <UploadInvoice projectId={projectId} hitoId={hito.id} onDone={close} />}
          {dialog === "edit" && (
            <FieldsForm
              pending={pending}
              error={state?.error}
              onCancel={close}
              fields={[
                { name: "name", label: t("name"), defaultValue: hito.name, required: true },
                { name: "pct", label: t("pct"), defaultValue: f.pctInput(hito.pctBp), inputMode: "decimal", required: true },
                { name: "scope", label: t("scope"), multiline: true, defaultValue: hito.scope },
                { name: "billingMoment", label: t("moment"), defaultValue: hito.billingMoment },
              ]}
              onSubmit={({ pct, ...values }) =>
                run(() => updateHitoAction(projectId, hito.id, { ...values, pctBp: f.hundredths(pct ?? "") }), close)
              }
            />
          )}
        </Modal>
      )}
    </div>
  );
}

/** Mounted only while the modal is open, so each upload starts afresh. */
function UploadInvoice({ projectId, hitoId, onDone }: { projectId: string; hitoId: string; onDone: () => void }) {
  const [state, upload, uploading] = useActionState(
    async (prev: ObraState, formData: FormData) => {
      const result = await uploadHitoFileAction(projectId, hitoId, "invoice", prev, formData);
      if (result?.success) onDone();
      return result;
    },
    null,
  );
  return <InvoiceForm action={upload} pending={uploading} error={state?.error} onCancel={onDone} />;
}
