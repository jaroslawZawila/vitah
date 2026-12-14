import { notFound } from "next/navigation";
import { getRemittanceForm } from "../../../../actions/remittances";
import NewRemittanceScreen from "./NewRemittanceScreen";

/** Gerencia › Remesas › nueva: the approved invoices to pay, and why the others can't go in. */
export default async function NewRemittancePage() {
  const form = await getRemittanceForm();
  if (!form) notFound();
  return <NewRemittanceScreen form={form} />;
}
