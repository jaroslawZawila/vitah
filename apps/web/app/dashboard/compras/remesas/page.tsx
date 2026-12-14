import { redirect } from "next/navigation";
import { REMITTANCES_LIST_HREF } from "../../projects/[id]/components/purchasing/links";

/** The old Compras › Remesas: the remittances are in Gerencia now. */
export default function OldRemittancesPage() {
  redirect(REMITTANCES_LIST_HREF);
}
