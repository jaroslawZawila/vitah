import { redirect } from "next/navigation";
import { purchasesHref } from "../../../components/purchasing/links";

/** The old new-request form (retired, CV-07): a purchase starts as a request for an offer, from the obra's Compras list. */
export default async function OldNewPurchaseRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(purchasesHref(id));
}
