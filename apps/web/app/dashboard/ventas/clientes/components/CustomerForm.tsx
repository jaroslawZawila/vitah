"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { CustomerError, CustomerField } from "@repo/core/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { Field, FieldDescription, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import FormError from "../../../components/FormError";

export type CustomerValues = Record<CustomerField, string>;

/** The form's fields in order: name, tax id, contact, then the billing address. */
const FIELDS: {
  name: CustomerField;
  type?: string;
  wide?: boolean;
  required?: boolean;
  autoComplete?: string;
}[] = [
  { name: "firstName", required: true },
  { name: "surnames" },
  { name: "taxId" },
  { name: "email", type: "email" },
  { name: "phone", type: "tel" },
  { name: "address", wide: true },
  { name: "postalCode" },
  { name: "city" },
  { name: "province" },
];

/** Presentational: a customer's record, new or changed. Every field as typed; core checks and normalises them. */
export default function CustomerForm({
  titleId,
  initial,
  submitLabel,
  pending,
  error,
  onSubmit,
  cancelHref,
}: {
  /** The page's heading, which names the form. */
  titleId: string;
  initial?: Partial<CustomerValues>;
  submitLabel: string;
  pending: boolean;
  error?: CustomerError;
  onSubmit: (values: CustomerValues) => void;
  /** Where Cancelar goes back to. */
  cancelHref: string;
}) {
  const t = useTranslations("customers.form");
  return (
    <form
      className={cardVariants()}
      aria-labelledby={titleId}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        onSubmit(
          Object.fromEntries(
            FIELDS.map(({ name }) => [name, String(data.get(name) ?? "")]),
          ) as CustomerValues,
        );
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        {FIELDS.map((field) => (
          <Field
            key={field.name}
            className={field.wide ? "md:col-span-2" : undefined}
          >
            <Label htmlFor={`customer-${field.name}`}>{t(field.name)}</Label>
            <Input
              id={`customer-${field.name}`}
              name={field.name}
              type={field.type ?? "text"}
              required={field.required}
              defaultValue={initial?.[field.name] ?? ""}
              autoComplete="off"
            />
            {field.name === "firstName" && (
              <FieldDescription>{t("firstNameHint")}</FieldDescription>
            )}
            {field.name === "taxId" && (
              <FieldDescription>{t("taxIdHint")}</FieldDescription>
            )}
          </Field>
        ))}
      </div>
      <FormError namespace="customers.errors" error={error} />
      <FormActions>
        <Link href={cancelHref} className={buttonVariants({ variant: "outline" })}>
          {t("cancel")}
        </Link>
        <Button type="submit" disabled={pending}>
          {submitLabel}
        </Button>
      </FormActions>
    </form>
  );
}
