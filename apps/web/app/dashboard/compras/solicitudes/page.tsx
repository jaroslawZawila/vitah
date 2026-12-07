import { redirect } from "next/navigation";
import { COMPANY_PURCHASES_HREF } from "../../projects/[id]/components/purchasing/links";

/**
 * The old Compras › Solicitudes (the internal purchase requests and their approval), retired with its circuit
 * (CV-02/CV-07): a purchase starts as a request for an offer in Compras' one list, where this address now goes.
 */
export default function OldRequestsPage() {
  redirect(COMPANY_PURCHASES_HREF);
}
