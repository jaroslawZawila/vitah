"use client";

// Container for a contract: its file (each Word version, the signed copy, the annexes: none ever replaced), the
// check of both signatures that makes it «Firmado», and the accepted revision's hitos it lists. Administración,
// admins and managers write. The views take props only.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SalesContractDetail, SalesContractFileKind } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { addContractFileAction, confirmSignedAction } from "../../../../actions/contracts";
import BackLink from "../../../components/BackLink";
import FormError from "../../../components/FormError";
import { touchLink } from "../../../components/touch";
import { useVatLabel } from "../../../components/vat-basis";

const fileUrl = (contractId: string, fileId: string) => `/api/v1/sales/contracts/${contractId}/files/${fileId}`;

export default function ContractScreen({ contract, canWrite }: { contract: SalesContractDetail; canWrite: boolean }) {
  const t = useTranslations("sales.contract");
  const f = useFormat();
  const vat = useVatLabel();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [kind, setKind] = useState<SalesContractFileKind>("word");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [companySigned, setCompanySigned] = useState(false);
  const [clientSigned, setClientSigned] = useState(false);
  const hasSigned = contract.files.some((x) => x.kind === "signed");
  const newestWord = contract.files.find((x) => x.kind === "word");

  function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    startTransition(async () => {
      const data = new FormData();
      data.set("kind", kind);
      data.set("file", file);
      if (note.trim()) data.set("note", note.trim());
      const result = await addContractFileAction(contract.id, data);
      if (result?.success) {
        setFile(null);
        setNote("");
        router.refresh();
      } else setError(result?.error ?? "generic");
    });
  }

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await confirmSignedAction(contract.id, {
        companySigned: true,
        clientSigned: true,
      });
      if (result?.success) router.refresh();
      else setError(result?.error ?? "generic");
    });
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-col gap-1.5">
        <BackLink href="/dashboard/ventas/contratos" />
        <span className="eyebrow">{t("eyebrow", { ref: contract.projectRef })}</span>
        <div className="flex flex-wrap items-center gap-3">
          <h1>{contract.clientName ?? contract.projectRef}</h1>
          <Badge variant={contract.status === "signed" ? "good" : "yel"}>{t(`status.${contract.status}`)}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("summary", {
            address: contract.address,
            number: String(contract.revisionNumber).padStart(2, "0"),
          })}{" "}
          · {vat(f.money(contract.amountCents), "excl")}
        </p>
      </header>
      <FormError namespace="sales.errors" error={error} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>{t("files")}</h2>
              {newestWord && (
                <a
                  href={fileUrl(contract.id, newestWord.id)}
                  className={cn("text-sm font-semibold hover:underline", touchLink)}
                >
                  {t("downloadWord")}
                </a>
              )}
            </div>
            <ul className="flex flex-col gap-1.5">
              {contract.files.map((x) => (
                <li
                  key={x.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-[10px] border bg-raise px-3 py-2 text-sm",
                    !x.current && "text-muted-foreground",
                  )}
                >
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <a
                      href={fileUrl(contract.id, x.id)}
                      className={cn("min-w-0 font-semibold hover:underline", touchLink)}
                    >
                      {t(`kind.${x.kind}`, { version: x.version })} · {x.filename}
                    </a>
                    {/* Each annex is a document of its own: only the Word and the signed copy have versions. */}
                    {x.kind !== "annex" && (
                      <Badge variant="outline">{x.current ? t("current") : t("superseded")}</Badge>
                    )}
                  </span>
                  <span className="text-meta text-muted-foreground">
                    {f.fileSize(x.sizeBytes)} · {f.dateTime(x.uploadedAt)}
                    {x.uploadedBy ? ` · ${x.uploadedBy}` : ""}
                    {x.note ? ` · ${x.note}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-meta text-muted-foreground">{t("filesHint")}</p>
            {canWrite && (
              <form onSubmit={upload} className="flex flex-col gap-3 border-t pt-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <Label htmlFor="contract-kind">{t("uploadKind")}</Label>
                    <NativeSelect
                      id="contract-kind"
                      value={kind}
                      onChange={(e) => setKind(e.target.value as SalesContractFileKind)}
                    >
                      <NativeSelectOption value="word">{t("kinds.word")}</NativeSelectOption>
                      <NativeSelectOption value="signed">{t("kinds.signed")}</NativeSelectOption>
                      <NativeSelectOption value="annex">{t("kinds.annex")}</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Field>
                    <Label htmlFor="contract-file">{t("file")}</Label>
                    <Input
                      id="contract-file"
                      type="file"
                      accept={kind === "word" ? ".docx" : "application/pdf"}
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      required
                    />
                  </Field>
                </div>
                <Field>
                  <Label htmlFor="contract-note">{t("note")}</Label>
                  <Input id="contract-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <FormActions>
                  <Button type="submit" disabled={pending || !file}>
                    {pending ? t("uploading") : t("upload")}
                  </Button>
                </FormActions>
              </form>
            )}
          </Card>

          <Card className="flex flex-col gap-3">
            <h2>{t("signatures")}</h2>
            {contract.status === "signed" ? (
              <p className="text-sm">
                {t("signedBy", {
                  name: contract.signedCheckedBy ?? "—",
                  date: contract.signedCheckedAt ? f.dateTime(contract.signedCheckedAt) : "—",
                })}
              </p>
            ) : !hasSigned ? (
              <p className="text-sm text-muted-foreground">{t("needSigned")}</p>
            ) : canWrite ? (
              <div className="flex flex-col gap-2.5">
                <label className="flex min-h-11 items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={companySigned}
                    onChange={(e) => setCompanySigned(e.target.checked)}
                  />
                  {t("companySigned")}
                </label>
                <label className="flex min-h-11 items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={clientSigned}
                    onChange={(e) => setClientSigned(e.target.checked)}
                  />
                  {t("clientSigned")}
                </label>
                <Button
                  className="w-full sm:w-fit"
                  disabled={pending || !companySigned || !clientSigned}
                  onClick={confirm}
                >
                  {t("confirmSigned")}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t("pendingSignatures")}</p>
            )}
          </Card>
        </div>

        <Card className="flex min-w-0 flex-col gap-3">
          <h2>{t("hitos")}</h2>
          <ul className="flex flex-col gap-1.5 text-sm">
            {contract.hitos.map((h) => (
              <li key={h.code} className="flex justify-between gap-3 border-b pb-1.5">
                <span className="min-w-0">
                  {h.code} · {h.name} <span className="text-meta text-muted-foreground">{f.percent(h.pctBp)}</span>
                </span>
                <span className="num flex-none">{f.money(h.amountCents)}</span>
              </li>
            ))}
          </ul>
          <p className="text-meta text-muted-foreground">{t("hitosHint")}</p>
        </Card>
      </div>
    </div>
  );
}
