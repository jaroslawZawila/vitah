"use client";

// Container for the project's "Cliente" card (General tab): the only part that calls server actions. The project's
// customer (Ventas › Clientes) is the name its budgets, contract and invoices carry; their app account, if they have
// one, sees the home in the app. Admins, managers and Administración pick it; anyone else reads it.

import Link from "next/link";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import type { CustomerError, CustomerOption } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { setProjectCustomerAction } from "../../../../actions/customers";
import FormError from "../../../components/FormError";
import { touchLink } from "../../../components/touch";
import { useConfirm } from "../../../components/useConfirm";
import {
  customerHref,
  newCustomerHref,
} from "../../../ventas/clientes/components/links";

export default function CustomerCard({
  projectId,
  customerId,
  appClient,
  options,
  canEdit,
}: {
  projectId: string;
  customerId: string | null;
  /** The project's app client (its customer's account), if any. */
  appClient: { name: string | null; email: string } | null;
  options: CustomerOption[];
  canEdit: boolean;
}) {
  const t = useTranslations("projectDetailPage.customer");
  const confirm = useConfirm("customers.errors");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<CustomerError | undefined>();
  const [pending, startTransition] = useTransition();
  const current = options.find((o) => o.id === customerId) ?? null;

  function save(id: string | null) {
    startTransition(async () => {
      const result = await setProjectCustomerAction(projectId, id);
      setError(result?.error);
      if (result?.success) setPicking(false);
    });
  }

  return (
    <section
      className={cn(cardVariants(), "gap-3")}
      aria-labelledby="project-customer-title"
    >
      <h2 id="project-customer-title">{t("title")}</h2>
      {current && !picking ? (
        <>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="num font-semibold text-brand-ink">
              {current.code}
            </span>
            <Link
              href={customerHref(current.id)}
              className={cn("font-semibold hover:underline", touchLink)}
            >
              {current.name}
            </Link>
          </span>
          <span className="flex flex-wrap items-center gap-2 text-sm">
            {appClient ? (
              <>
                <Badge variant="good">{t("appActive")}</Badge>
                <span className="text-muted-foreground wrap-anywhere">
                  {appClient.email}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">
                {t(current.hasApp ? "appClosed" : "noApp")}
              </span>
            )}
          </span>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPicking(true)}
              >
                {t("change")}
              </Button>
              <Button
                type="button"
                variant="ghost-destructive"
                size="sm"
                onClick={() =>
                  confirm.ask({
                    t,
                    key: "removeDialog",
                    values: { name: current.name },
                    destructive: true,
                    action: () => setProjectCustomerAction(projectId, null),
                  })
                }
              >
                {t("remove")}
              </Button>
            </div>
          )}
        </>
      ) : canEdit ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            save(
              String(
                new FormData(event.currentTarget).get("customerId") ?? "",
              ) || null,
            );
          }}
        >
          <p className="text-sm text-muted-foreground">{t("intro")}</p>
          {options.length > 0 && (
            <Field>
              <Label htmlFor="project-customer">{t("customer")}</Label>
              <NativeSelect
                id="project-customer"
                name="customerId"
                required
                defaultValue={current?.id ?? ""}
              >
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
          )}
          <FormError namespace="customers.errors" error={error} />
          <div className="flex flex-wrap items-center gap-2">
            {options.length > 0 && (
              <Button type="submit" disabled={pending}>
                {t("save")}
              </Button>
            )}
            {picking && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setPicking(false)}
              >
                {t("cancel")}
              </Button>
            )}
            <Link
              href={newCustomerHref()}
              className={cn(
                "text-sm font-medium text-info hover:underline",
                touchLink,
              )}
            >
              {t("new")}
            </Link>
          </div>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">{t("none")}</p>
      )}
      {confirm.dialog}
    </section>
  );
}
