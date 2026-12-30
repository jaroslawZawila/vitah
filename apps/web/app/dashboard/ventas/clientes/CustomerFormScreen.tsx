"use client";

// Container for a customer's form, new (Ventas › Clientes › Nuevo) or changed (… › Editar).

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { CustomerDetail, CustomerError } from "@repo/core/contract";
import {
  createCustomerAction,
  updateCustomerAction,
} from "../../../actions/customers";
import BackLink from "../../components/BackLink";
import PageHeader from "../../components/PageHeader";
import { useIdempotencyKey } from "../../components/useIdempotencyKey";
import CustomerForm, { type CustomerValues } from "./components/CustomerForm";
import { CUSTOMERS_HREF, customerHref } from "./components/links";

export default function CustomerFormScreen({
  customer,
}: {
  customer?: CustomerDetail;
}) {
  const t = useTranslations("customers.form");
  const router = useRouter();
  const [error, setError] = useState<CustomerError | undefined>();
  const [pending, startTransition] = useTransition();
  // A new customer takes a number: sent twice (a double click), it is created once.
  const createKey = useIdempotencyKey();
  const back = customer ? customerHref(customer.id) : CUSTOMERS_HREF;

  function submit(values: CustomerValues) {
    startTransition(async () => {
      const result = customer
        ? await updateCustomerAction(customer.id, values)
        : await createKey.submit(values, (idempotencyKey) => createCustomerAction({ ...values, idempotencyKey }));
      if (!result?.success) return setError(result?.error);
      router.push(
        customer ? customerHref(customer.id) : customerHref(result.id!),
      );
    });
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        back={<BackLink href={back} />}
        eyebrow={customer?.code}
        title={customer ? t("editTitle") : t("newTitle")}
        titleId="customer-form-title"
        description={t("intro")}
      />
      <CustomerForm
        titleId="customer-form-title"
        submitLabel={customer ? t("save") : t("create")}
        initial={
          customer && {
            firstName: customer.firstName,
            surnames: customer.surnames ?? "",
            taxId: customer.taxId ?? "",
            email: customer.email ?? "",
            phone: customer.phone ?? "",
            address: customer.address ?? "",
            postalCode: customer.postalCode ?? "",
            city: customer.city ?? "",
            province: customer.province ?? "",
          }
        }
        pending={pending}
        error={error}
        onSubmit={submit}
        cancelHref={back}
      />
    </div>
  );
}
