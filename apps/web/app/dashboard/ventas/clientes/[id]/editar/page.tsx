import { notFound } from "next/navigation";
import { getCustomer } from "../../../../../actions/customers";
import { forbidden } from "../../../../../../lib/access";
import CustomerFormScreen from "../../CustomerFormScreen";

/** A customer's record, changed: Administración's roles. */
export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await getCustomer(id);
  if (!customer) notFound();
  if (!customer.canEdit) forbidden();
  return <CustomerFormScreen customer={customer} />;
}
