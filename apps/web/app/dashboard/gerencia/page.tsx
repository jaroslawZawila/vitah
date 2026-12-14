import { redirect } from "next/navigation";
import { PAYMENTS_HREF } from "../projects/[id]/components/purchasing/links";

/** Gerencia opens on Pagos. */
export default function ManagementPage() {
  redirect(PAYMENTS_HREF);
}
