import { redirect } from "next/navigation";
import { purchasesHref } from "../../../components/purchasing/links";

/**
 * An old internal purchase request's page (SOL-003), retired with its approval circuit (CV-02/CV-07): the obra's
 * Compras list now holds its purchases. The request itself is kept (`/api/v1/purchases/requests/:id`).
 */
export default async function OldPurchaseRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(purchasesHref(id));
}
