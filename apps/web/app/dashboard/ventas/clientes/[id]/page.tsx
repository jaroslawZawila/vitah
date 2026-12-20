import { notFound } from "next/navigation";
import { getCustomer } from "../../../../actions/customers";
import CustomerScreen from "./CustomerScreen";

/** A customer's record: data, homes, PDFs, app account and history. */
export default async function CustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await getCustomer(id);
  if (!customer) notFound();
  return <CustomerScreen customer={customer} />;
}
