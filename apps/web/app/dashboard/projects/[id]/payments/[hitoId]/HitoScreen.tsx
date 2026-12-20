"use client";

// Container for a hito (P-Hito): the only part that knows about server
// actions. The views in ../../components/obra take props only.

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import type { HitoSalesChoice, Hito, HitoEvent, HitoFileKind, HitoPayment, NewHitoPaymentInput, ProjectPhoto } from "@repo/core/contract";
import {
  addCheckAction,
  addHitoPaymentAction,
  cancelHitoPaymentAction,
  deleteCheckAction,
  removeHitoFileAction,
  setActaPhotosAction,
  setHitoSalesStateAction,
  updateCheckAction,
  updateHitoAction,
  uploadHitoFileAction,
} from "../../../../../actions/obra";
import { Button } from "@/components/ui/button";
import type { ObraState } from "../../../../../actions/run";
import FormError from "../../../../components/FormError";
import { useConfirm, type ConfirmRequest } from "../../../../components/useConfirm";
import Modal from "../../components/Modal";
import { muted } from "../../components/obra/classes";
import FieldsForm from "../../components/obra/FieldsForm";
import { useObraFormat } from "../../components/obra/format";
import {
  HitoConditions,
  HitoFileCard,
  HitoFileForm,
  HitoNotes,
  HitoSteps,
  PaymentsCard,
  PhotoPicker,
  SalesCard,
} from "../../components/obra/HitoParts";
import { HitoHistory } from "../../components/obra/HitoHistory";
import PhotoStrip from "../../components/obra/PhotoStrip";
import { useObraAction } from "../../components/obra/useObraAction";
import { projectPhotoUrl } from "../../components/photoUrl";
import TabHeader from "../../components/TabHeader";
import BackLink from "../../../../components/BackLink";
import { useIdempotencyKey } from "../../../../components/useIdempotencyKey";
import { formWithFile } from "../../../../compras/components/invoice-draft";

type Dialog = "photos" | "edit" | HitoFileKind;

/** A payment hito: its conditions, the signed acta, the invoice, its state in Ventas, the payments and their history. */
export default function HitoScreen({
  projectId,
  projectRef,
  hito,
  payments,
  events,
  today,
  photos,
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
  /** The project's photos, to pick the acta's from. */
  photos: ProjectPhoto[];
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
  const fileUrl = (kind: HitoFileKind) => `/api/v1/projects/${projectId}/hitos/${hito.id}/files/${kind}`;
  const eventFileUrl = (kind: HitoFileKind, eventId: string, previous = false) =>
    `${fileUrl(kind)}?eventId=${encodeURIComponent(eventId)}${previous ? "&previous=1" : ""}`;
  const thumbUrl = (photo: ProjectPhoto) => projectPhotoUrl(projectId, photo.id, "thumb");
  const actaPhotos = photos.filter((p) => hito.photoIds.includes(p.id));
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
  const removeFile = (kind: HitoFileKind) =>
    (kind === "invoice" ? biller : editor)(() => ask(`removeDialog.${kind}`, { code: hito.code }, () => removeHitoFileAction(projectId, hito.id, kind)));

  const titles: Record<Dialog, string> = {
    photos: t("pickerTitle"),
    edit: t("editTitle"),
    acta: t("uploadActa"),
    invoice: t("uploadInvoice"),
  };

  return (
    <div className="flex flex-col gap-5">
      <BackLink href={`/dashboard/projects/${projectId}/payments`} />
      <TabHeader
        projectRef={t("label", { ref: projectRef, code: hito.code, pct: f.share(hito.pctBp) })}
        title={hito.name}
        summary={t("summary", {
          moment: hito.billingMoment,
          amount: f.money(hito.amountCents),
          vat: f.money(hito.vatCents),
          total: f.money(hito.totalCents),
        })}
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
          <HitoConditions
            hito={hito}
            onToggle={editor((id: string, done: boolean) => run(() => updateCheckAction(projectId, id, { done })))}
            onAdd={editor((label: string) => run(() => addCheckAction(projectId, hito.id, label)))}
            onDelete={editor((id: string) => run(() => deleteCheckAction(projectId, id)))}
          />
          <HitoFileCard
            title={t("actaTitle")}
            href={hito.actaSignedOn && fileUrl("acta")}
            fileName={t("actaFile", { code: hito.code })}
            detail={hito.actaSignedOn ? t("actaSigned", { date: f.date(hito.actaSignedOn) }) : ""}
            empty={t("noActa")}
            uploadLabel={t("uploadActa")}
            onUpload={editor(() => setDialog("acta"))}
            onRemove={removeFile("acta")}
          >
            {canManage && (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setDialog("photos")}>
                {t("choosePhotos")}
              </Button>
            )}
            {actaPhotos.length > 0 ? (
              <PhotoStrip photos={actaPhotos} thumbUrl={thumbUrl} />
            ) : (
              <span className={muted}>{t("noActaPhotos")}</span>
            )}
          </HitoFileCard>
          <HitoFileCard
            title={t("invoiceTitle")}
            href={hito.invoicedOn && fileUrl("invoice")}
            fileName={t("invoiceFile", { code: hito.code })}
            detail={
              hito.invoicedOn
                ? `${hito.invoiceNumber ? `${t("invoiceNumbered", { number: hito.invoiceNumber })} · ` : ""}${t("invoiceIssued", { date: f.date(hito.invoicedOn), amount: f.money(hito.totalCents) })}`
                : ""
            }
            empty={t("noInvoice")}
            uploadLabel={t("uploadInvoice")}
            onUpload={biller(() => setDialog("invoice"))}
            onRemove={removeFile("invoice")}
          >
            {hito.dueOn && <span className={muted}>{t("dueNote", { date: f.date(hito.dueOn) })}</span>}
          </HitoFileCard>
          <HitoHistory events={events} fileUrl={eventFileUrl} />
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          <SalesCard
            hito={hito}
            pending={pending}
            onSalesState={editor((next: HitoSalesChoice) => run(() => setHitoSalesStateAction(projectId, hito.id, { state: next })))}
            onInvoiceOnSigning={editor((on: boolean) => run(() => updateHitoAction(projectId, hito.id, { invoiceOnSigning: on })))}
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
          <HitoNotes hito={hito} />
        </aside>
      </div>
      {confirm.dialog}

      {dialog && (
        <Modal open onOpenChange={(isOpen) => !isOpen && close()} title={titles[dialog]}>
          {dialog === "photos" && (
            <PhotoPicker
              photos={photos}
              initial={hito.photoIds}
              thumbUrl={thumbUrl}
              pending={pending}
              onCancel={close}
              onSave={(ids) => run(() => setActaPhotosAction(projectId, hito.id, ids), close)}
            />
          )}
          {(dialog === "acta" || dialog === "invoice") && (
            <UploadFile projectId={projectId} hitoId={hito.id} kind={dialog} onDone={close} />
          )}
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
function UploadFile({
  projectId,
  hitoId,
  kind,
  onDone,
}: {
  projectId: string;
  hitoId: string;
  kind: HitoFileKind;
  onDone: () => void;
}) {
  const [state, upload, uploading] = useActionState(
    async (prev: ObraState, formData: FormData) => {
      const result = await uploadHitoFileAction(projectId, hitoId, kind, prev, formData);
      if (result?.success) onDone();
      return result;
    },
    null,
  );
  return (
    <HitoFileForm kind={kind} action={upload} pending={uploading} error={state?.error} onCancel={onDone} />
  );
}
