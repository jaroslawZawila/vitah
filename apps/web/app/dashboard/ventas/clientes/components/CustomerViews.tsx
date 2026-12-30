"use client";

// Presentational parts of a customer's record (Ventas › Clientes › ficha). They take data and callbacks only;
// CustomerScreen wires them to the server actions.

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  MAX_DOCUMENT_BYTES,
  type CustomerDetail,
  type CustomerEvent,
  type CustomerField,
} from "@repo/core/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { Field, FieldDescription, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusPill } from "@/components/ui/status-pill";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import NewPasswordField from "../../../components/NewPasswordField";
import { touchLink } from "../../../components/touch";
import { AppPill } from "./CustomerList";
import { editCustomerHref } from "./links";

const link = cn("font-medium text-info hover:underline", touchLink);
const head = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1";

/** The record's fields, and the way to change them. */
export function DataCard({ customer }: { customer: CustomerDetail }) {
  const t = useTranslations("customers.form");
  const rows: [CustomerField, string | null][] = [
    ["taxId", customer.taxId],
    ["email", customer.email],
    ["phone", customer.phone],
    ["address", customer.address],
    ["postalCode", customer.postalCode],
    ["city", customer.city],
    ["province", customer.province],
  ];
  return (
    <section className={cardVariants()} aria-labelledby="customer-data-title">
      <div className={head}>
        <h2 id="customer-data-title">{t("dataTitle")}</h2>
        {customer.canEdit && (
          <Link
            href={editCustomerHref(customer.id)}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t("edit")}
          </Link>
        )}
      </div>
      <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {rows.map(([field, value]) => (
          <div key={field} className="contents">
            <dt className="text-muted-foreground">{t(field)}</dt>
            <dd className="m-0 wrap-anywhere">{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Their homes: the projects that name them. */
export function ProjectsCard({ customer }: { customer: CustomerDetail }) {
  const t = useTranslations("customers");
  return (
    <section
      className={cn(cardVariants(), "gap-2")}
      aria-labelledby="customer-projects-title"
    >
      <h2 id="customer-projects-title">{t("projectsTitle")}</h2>
      {customer.projects.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noProjects")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
          {customer.projects.map((p) => (
            <li key={p.id}>
              <Link
                href={`/dashboard/projects/${p.id}`}
                className={cn(link, "num")}
              >
                {p.ref}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-meta text-muted-foreground">{t("projectsHint")}</p>
    </section>
  );
}

/** The PDFs with their details, as uploaded (none replaced nor deleted), and one more. */
export function FilesCard({
  customer,
  fileUrl,
  onUpload,
  pending,
}: {
  customer: CustomerDetail;
  fileUrl: (fileId: string) => string;
  /** Omitted for those who don't keep the record. */
  onUpload?: (form: FormData, done: () => void) => void;
  pending: boolean;
}) {
  const t = useTranslations("customers.files");
  const f = useFormat();
  const [formKey, setFormKey] = useState(0);
  return (
    <section
      className={cn(cardVariants(), "gap-2.5")}
      aria-labelledby="customer-files-title"
    >
      <h2 id="customer-files-title">{t("title")}</h2>
      {customer.files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {customer.files.map((file) => (
            <li
              key={file.id}
              className="flex flex-wrap items-baseline justify-between gap-2 border-b py-2 text-sm last:border-b-0"
            >
              <a
                href={fileUrl(file.id)}
                download
                className={cn(link, "min-w-0 wrap-anywhere")}
              >
                {file.filename}
              </a>
              <span className="text-meta text-muted-foreground">
                {f.dateTime(file.createdAt)} · {file.uploadedBy ?? "—"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {onUpload && (
        <form
          key={formKey}
          className="flex flex-col gap-2 border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData();
            // From the input itself: what a form's FormData holds of a file differs between browsers and jsdom.
            const file = (
              event.currentTarget.elements.namedItem(
                "file",
              ) as HTMLInputElement | null
            )?.files?.[0];
            if (file) form.set("file", file);
            onUpload(form, () => setFormKey((k) => k + 1));
          }}
        >
          <Field>
            <Label htmlFor="customer-file">{t("add")}</Label>
            <Input
              id="customer-file"
              name="file"
              type="file"
              accept="application/pdf"
            />
            <FieldDescription>
              {t("hint", { mb: MAX_DOCUMENT_BYTES / 1024 / 1024 })}
            </FieldDescription>
          </Field>
          <FormActions>
            <Button type="submit" variant="outline" disabled={pending}>
              {t("upload")}
            </Button>
          </FormActions>
        </form>
      )}
    </section>
  );
}

/** Their app account: none (an admin sets one up), or its state with its password, deletion request and closing. */
export function AppAccountCard({
  customer,
  pending,
  onCreate,
  onSetPassword,
  onClearDeletion,
  onSetActive,
}: {
  customer: CustomerDetail;
  pending: boolean;
  /** The account's email and first password. Omitted for anyone but admins. */
  onCreate?: (email: string, password: string) => void;
  onSetPassword?: (form: FormData, done: () => void) => void;
  onClearDeletion?: () => void;
  onSetActive?: (active: boolean) => void;
}) {
  const t = useTranslations("customers.app");
  const f = useFormat();
  const [resetting, setResetting] = useState(false);
  const account = customer.appAccount;
  return (
    <section
      className={cn(cardVariants(), "gap-2.5")}
      aria-labelledby="customer-app-title"
    >
      <div className={head}>
        <h2 id="customer-app-title">{t("title")}</h2>
        <AppPill app={customer.app} />
      </div>
      {!account ? (
        onCreate ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              onCreate(
                String(data.get("email") ?? ""),
                String(data.get("password") ?? ""),
              );
            }}
          >
            <p className="text-sm text-muted-foreground">{t("none")}</p>
            <Field>
              <Label htmlFor="app-email">{t("email")}</Label>
              <Input
                id="app-email"
                name="email"
                type="email"
                required
                autoComplete="off"
                defaultValue={customer.email ?? ""}
              />
            </Field>
            <NewPasswordField label={t("password")} hint={t("passwordHint")} />
            <FormActions>
              <Button type="submit" disabled={pending}>
                {t("create")}
              </Button>
            </FormActions>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noneReadOnly")}</p>
        )
      ) : (
        <>
          <span className="text-sm wrap-anywhere">{account.email}</span>
          {account.deletionRequestedAt && (
            <span className="flex flex-wrap items-center gap-2">
              <StatusPill tone="attention">
                {t("deletionRequested", {
                  date: f.date(account.deletionRequestedAt),
                })}
              </StatusPill>
              {onClearDeletion && (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={onClearDeletion}
                >
                  {t("clearDeletion")}
                </Button>
              )}
            </span>
          )}
          {resetting && onSetPassword ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                onSetPassword(new FormData(event.currentTarget), () =>
                  setResetting(false),
                );
              }}
            >
              <NewPasswordField
                label={t("newPassword")}
                hint={t("passwordHint")}
              />
              <FormActions>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setResetting(false)}
                >
                  {t("cancel")}
                </Button>
                <Button type="submit" disabled={pending}>
                  {t("savePassword")}
                </Button>
              </FormActions>
            </form>
          ) : (
            (onSetPassword || onSetActive) && (
              <span className="flex flex-wrap items-center gap-2">
                {account.active && onSetPassword && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setResetting(true)}
                  >
                    {t("setPassword")}
                  </Button>
                )}
                {onSetActive && (
                  <Button
                    type="button"
                    variant={account.active ? "ghost-destructive" : "outline"}
                    size="sm"
                    disabled={pending}
                    onClick={() => onSetActive(!account.active)}
                  >
                    {account.active ? t("close.button") : t("reopen.button")}
                  </Button>
                )}
              </span>
            )
          )}
        </>
      )}
      <p className="text-meta text-muted-foreground">{t("hint")}</p>
    </section>
  );
}

/** One entry of the history in words. */
function EventText({ event }: { event: CustomerEvent }) {
  const t = useTranslations("customers.history");
  const tf = useTranslations("customers.form");
  switch (event.action) {
    case "created":
      return t(
        event.detail.from === "app_account" ? "createdFromApp" : "created",
      );
    case "file_added":
      return t("fileAdded", { name: event.detail.filename });
    case "app_account_linked":
      return t("appLinked", { email: event.detail.email });
    case "updated":
      return (
        <>
          {t("updated")}
          <ul className="m-0 list-none p-0 text-muted-foreground">
            {Object.entries(event.detail.changes).map(([field, change]) => (
              <li key={field} className="wrap-anywhere">
                {t("change", {
                  field: tf(field as CustomerField),
                  from: change?.from ?? "—",
                  to: change?.to ?? "—",
                })}
              </li>
            ))}
          </ul>
        </>
      );
  }
}

/** Every change to the record, newest first, with who and when. */
export function HistoryCard({ events }: { events: CustomerEvent[] }) {
  const t = useTranslations("customers.history");
  const f = useFormat();
  return (
    <section
      className={cn(cardVariants(), "gap-2")}
      aria-labelledby="customer-history-title"
    >
      <h2 id="customer-history-title">{t("title")}</h2>
      <ul className="m-0 list-none p-0">
        {events.map((event) => (
          <li
            key={event.id}
            className="grid gap-x-4 gap-y-0.5 border-b py-2.5 text-sm last:border-b-0 sm:grid-cols-[150px_minmax(0,1fr)]"
          >
            <time
              dateTime={event.at}
              className="num text-meta text-muted-foreground"
            >
              {f.dateTime(event.at)}
            </time>
            <div className="min-w-0">
              <EventText event={event} />
              {event.userName && (
                <span className="text-muted-foreground">
                  {" "}
                  · {event.userName}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
