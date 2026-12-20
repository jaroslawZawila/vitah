import { notFound } from "next/navigation";
import { canAdminister } from "@repo/core";
import { getCustomers } from "../../../actions/customers";
import CustomersScreen from "./CustomersScreen";

/** Ventas › Clientes: the tenant's customers, searched on the server (`?q=`). */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const result = await getCustomers(query);
  if (!result) notFound();
  return (
    <CustomersScreen
      customers={result.customers}
      q={query}
      canCreate={canAdminister(result.role)}
    />
  );
}
