"use client";

// Container for a supplier's bank accounts (Compras › Proveedores): the current one, its independent verification
// and the ones it replaced. A change is a new account, unverified until a person checks it by another channel; only
// then it goes into a remittance. Administración, admins and managers write.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SupplierBankAccount } from "@repo/core/contract";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldDescription, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusPill } from "@/components/ui/status-pill";
import { useFormat } from "@/lib/format";
import { setBankAccountAction, verifyBankAccountAction } from "../../../../actions/remittances";
import FormError from "../../../components/FormError";

export default function BankAccountsPanel({
  subcontractorId,
  accounts,
  canWrite,
}: {
  subcontractorId: string;
  accounts: SupplierBankAccount[];
  canWrite: boolean;
}) {
  const t = useTranslations("remittances.bank");
  const f = useFormat();
  const router = useRouter();
  const [iban, setIban] = useState("");
  const [holder, setHolder] = useState("");
  const [note, setNote] = useState("");
  // The account's form, opened on demand.
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const current = accounts.find((a) => !a.supersededAt);
  const older = accounts.filter((a) => a.supersededAt);

  function closeForm() {
    setEditing(false);
    setError(null);
    setIban("");
    setHolder("");
  }

  function run(fn: () => Promise<{ success?: boolean; error?: string } | null>, done: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (result?.success) {
        done();
        router.refresh();
      } else setError(result?.error ?? "generic");
    });
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2>{t("title")}</h2>
      {current ? (
        <div className="flex flex-col gap-1.5 rounded-[10px] border bg-raise p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="num font-semibold select-all">{current.iban}</span>
            <StatusPill tone={current.verifiedAt ? "done" : "attention"}>
              {current.verifiedAt ? t("verified") : t("unverified")}
            </StatusPill>
          </div>
          <span>{t("holder", { holder: current.holder })}</span>
          <span className="text-meta text-muted-foreground">
            {t("entered", {
              name: current.createdBy ?? "—",
              date: f.dateTime(current.createdAt),
            })}
          </span>
          {current.verifiedAt ? (
            <span className="text-meta text-muted-foreground">
              {t("verifiedBy", {
                name: current.verifiedBy ?? "—",
                date: f.dateTime(current.verifiedAt),
                note: current.verificationNote ?? "",
              })}
            </span>
          ) : (
            <p className="text-meta text-warn">{t("unverifiedHint")}</p>
          )}
          {canWrite && !current.verifiedAt && (
            <div className="flex flex-col gap-2 border-t pt-2.5 sm:flex-row sm:items-end">
              <Field className="flex-1">
                <Label htmlFor="bank-verify">{t("how")}</Label>
                <Input
                  id="bank-verify"
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("howPlaceholder")}
                />
              </Field>
              <Button
                disabled={pending || !note.trim()}
                onClick={() =>
                  run(
                    () => verifyBankAccountAction(current.id, { note }),
                    () => setNote(""),
                  )
                }
              >
                {t("verify")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      )}
      {!editing && <FormError namespace="purchasing.errors" error={error} />}
      {canWrite && !editing && (
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-fit"
          onClick={() => {
            setError(null);
            setEditing(true);
          }}
        >
          {current ? t("change") : t("add")}
        </Button>
      )}
      {canWrite && editing && (
        <form
          aria-label={current ? t("change") : t("add")}
          className="flex flex-col gap-3 border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => setBankAccountAction(subcontractorId, { iban, holder }), closeForm);
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <Label htmlFor="bank-iban">{current ? t("newIban") : t("iban")}</Label>
              <Input id="bank-iban" value={iban} onChange={(e) => setIban(e.target.value)} required />
            </Field>
            <Field>
              <Label htmlFor="bank-holder">{t("holderLabel")}</Label>
              <Input
                id="bank-holder"
                value={holder}
                maxLength={200}
                onChange={(e) => setHolder(e.target.value)}
                required
              />
            </Field>
          </div>
          <FieldDescription>{t("changeHint")}</FieldDescription>
          <FormError namespace="purchasing.errors" error={error} />
          <FormActions>
            <Button type="button" variant="outline" onClick={closeForm}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {t("save")}
            </Button>
          </FormActions>
        </form>
      )}
      {older.length > 0 && (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">
            {t("history", { count: older.length })}
          </summary>
          <ul className="flex flex-col gap-1">
            {older.map((a) => (
              <li key={a.id} className="text-meta text-muted-foreground">
                <span className="num">{a.iban}</span> · {a.holder} · {t("replaced", { date: f.date(a.supersededAt) })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
