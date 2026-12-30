"use client";

// Container for the project's "Cliente" tile (General tab): the only part that calls server actions. The project's
// customer (Ventas › Clientes) is the name its budgets, contract and invoices carry; their app account, if they have
// one, sees the home in the app. Admins, managers and Administración pick it; anyone else reads it.

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import type { CustomerError, CustomerOption } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { setProjectCustomerAction } from "../../../../actions/customers";
import type { ActionState } from "../../../../actions/run";
import FormError from "../../../components/FormError";
import { touchLink } from "../../../components/touch";
import { useConfirm } from "../../../components/useConfirm";
import { customerHref, newCustomerHref } from "../../../ventas/clientes/components/links";
import { useObraAction } from "./obra/useObraAction";
import PersonTile from "./PersonTile";

export default function CustomerTile({
  projectId,
  customerId,
  inApp,
  options,
  canEdit,
}: {
  projectId: string;
  customerId: string | null;
  /** Their app account sees the home. */
  inApp: boolean;
  options: CustomerOption[];
  canEdit: boolean;
}) {
  const t = useTranslations("projectDetailPage.customer");
  const confirm = useConfirm("customers.errors");
  const [open, setOpen] = useState(false);
  const { state, pending, run, reset } = useObraAction<ActionState<CustomerError>>();
  const current = options.find((o) => o.id === customerId) ?? null;

  /** Stays while it saves: a refusal is said in it. */
  function toggle(next: boolean) {
    if (pending) return;
    reset();
    setOpen(next);
  }

  const panel = (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const chosen = String(new FormData(event.currentTarget).get("customerId") ?? "");
        run(() => setProjectCustomerAction(projectId, chosen || null), () => setOpen(false));
      }}
    >
      {options.length > 0 ? (
        <Field>
          <Label htmlFor="project-customer">{t("title")}</Label>
          <NativeSelect id="project-customer" name="customerId" required autoFocus defaultValue={current?.id ?? ""}>
            <NativeSelectOption value="" disabled>
              {t("choose")}
            </NativeSelectOption>
            {options.map((o) => (
              <NativeSelectOption key={o.id} value={o.id}>
                {o.code} · {o.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : (
        <p className="text-sm text-muted-foreground">{t("noneYet")}</p>
      )}
      <Link href={newCustomerHref()} className={cn("self-start text-sm font-medium text-info hover:underline", touchLink)}>
        {t("new")}
      </Link>
      <FormError namespace="customers.errors" error={state?.error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {current && (
          <Button
            type="button"
            variant="ghost-destructive"
            className="mr-auto -ml-2 px-2"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              confirm.ask({
                t,
                key: "removeDialog",
                values: { name: current.name },
                destructive: true,
                action: () => setProjectCustomerAction(projectId, null),
              });
            }}
          >
            {t("remove")}
          </Button>
        )}
        <Button type="button" variant="outline" disabled={pending} onClick={() => toggle(false)}>
          {t("cancel")}
        </Button>
        {options.length > 0 && (
          <Button type="submit" disabled={pending}>
            {t("save")}
          </Button>
        )}
      </div>
    </form>
  );

  return (
    <>
      <PersonTile
        label={t("title")}
        name={
          current && (
            <Link href={customerHref(current.id)} className={cn("hover:underline", touchLink)}>
              {current.name}
            </Link>
          )
        }
        none={t("none")}
        detail={
          inApp ? (
            <Badge variant="good">{t("appActive")}</Badge>
          ) : (
            <span className="text-muted-foreground">{t(current?.hasApp ? "appClosed" : "noApp")}</span>
          )
        }
        editor={canEdit ? { label: t("change"), pick: t("pick"), open, onOpenChange: toggle, panel } : undefined}
      />
      {confirm.dialog}
    </>
  );
}
