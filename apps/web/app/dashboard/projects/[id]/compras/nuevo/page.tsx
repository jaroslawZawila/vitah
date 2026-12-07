import { notFound } from "next/navigation";
import { forbidden } from "@/lib/access";
import { getPurchaseForm } from "../../../../../actions/purchasing";
import OrderFormScreen from "../OrderFormScreen";

/**
 * Compras › Nuevo pedido (admins and managers): an order by hand, without a request for an offer. `?capitulo=`
 * starts on that chapter's lines. (The old `?solicitud=`, an approved internal request, retired with them: CV-07.)
 */
export default async function NewPurchaseOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ capitulo?: string }>;
}) {
  const [{ id }, { capitulo }] = await Promise.all([params, searchParams]);
  const result = await getPurchaseForm(id);
  if (!result) notFound();
  if (!result.canManage) forbidden();
  return <OrderFormScreen projectId={id} form={result.form} chapter={capitulo} />;
}
