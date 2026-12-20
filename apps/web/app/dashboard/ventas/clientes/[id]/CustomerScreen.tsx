"use client";

// Container for a customer's record: the only part that calls server actions (the record's PDFs, the app account
// and its password, closing it). The views in ../components take props only.

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { customerName, type CustomerDetail } from "@repo/core/contract";
import { useFormat } from "@/lib/format";
import {
  clearDeletionRequestAction,
  setClientActiveAction,
  setClientPasswordAction,
} from "../../../../actions/clients";
import {
  addCustomerFileAction,
  createAppAccountAction,
} from "../../../../actions/customers";
import BackLink from "../../../components/BackLink";
import FormError from "../../../components/FormError";
import { useConfirm } from "../../../components/useConfirm";
import {
  AppAccountCard,
  DataCard,
  FilesCard,
  HistoryCard,
  ProjectsCard,
} from "../components/CustomerViews";
import { CUSTOMERS_HREF } from "../components/links";

export default function CustomerScreen({
  customer,
}: {
  customer: CustomerDetail;
}) {
  const t = useTranslations("customers");
  const f = useFormat();
  const confirm = useConfirm("customers.errors");
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  const name = customerName(customer);
  const account = customer.appAccount;

  /** Runs an action; its error shows above the cards. */
  const run = (
    action: () => Promise<{ error?: string; success?: boolean } | null>,
    done?: () => void,
  ) =>
    startTransition(async () => {
      const result = await action();
      setError(result?.error);
      if (result?.success) done?.();
    });

  return (
    <div className="flex flex-col gap-5">
      <BackLink href={CUSTOMERS_HREF} />
      <header className="min-w-0">
        <span className="eyebrow num">{customer.code}</span>
        <h1 className="mt-1.5 wrap-anywhere">{name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("since", { date: f.date(customer.createdAt) })}
        </p>
      </header>
      <FormError namespace="customers.errors" error={error} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <DataCard customer={customer} />
          <FilesCard
            customer={customer}
            pending={pending}
            fileUrl={(fileId) =>
              `/api/v1/customers/${customer.id}/files/${fileId}`
            }
            onUpload={
              customer.canEdit
                ? (form, done) =>
                    run(() => addCustomerFileAction(customer.id, form), done)
                : undefined
            }
          />
          <HistoryCard events={customer.events} />
        </div>
        <aside className="flex min-w-0 flex-col gap-5">
          <ProjectsCard customer={customer} />
          <AppAccountCard
            customer={customer}
            pending={pending || confirm.pending}
            onCreate={
              customer.canManageApp
                ? (email, password) =>
                    run(() =>
                      createAppAccountAction(customer.id, { email, password }),
                    )
                : undefined
            }
            onSetPassword={
              customer.canManageApp && account
                ? (form, done) =>
                    run(
                      () => setClientPasswordAction(account.userId, null, form),
                      done,
                    )
                : undefined
            }
            onClearDeletion={
              customer.canManageApp && account
                ? () =>
                    confirm.ask({
                      t,
                      key: "app.clearDeletionDialog",
                      values: { name },
                      action: () => clearDeletionRequestAction(account.userId),
                    })
                : undefined
            }
            onSetActive={
              customer.canManageApp && account
                ? (active) =>
                    confirm.ask({
                      t,
                      key: active ? "app.reopen" : "app.close",
                      values: { name },
                      destructive: !active,
                      action: () =>
                        setClientActiveAction(account.userId, active),
                    })
                : undefined
            }
          />
        </aside>
      </div>
      {confirm.dialog}
    </div>
  );
}
