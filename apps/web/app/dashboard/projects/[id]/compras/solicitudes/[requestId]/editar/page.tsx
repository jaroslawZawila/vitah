import { redirect } from "next/navigation";
import { flowViewHref } from "../../../../components/purchasing/links";

/** An old internal purchase request's form (retired, CV-07): the obra's Compras list. */
export default async function OldEditPurchaseRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(flowViewHref(id));
}
