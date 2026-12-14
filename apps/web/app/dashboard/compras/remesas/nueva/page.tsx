import { redirect } from "next/navigation";
import { NEW_REMITTANCE_HREF } from "../../../projects/[id]/components/purchasing/links";

/** The old Compras › Remesas › nueva: a remittance is prepared in Gerencia now. */
export default function OldNewRemittancePage() {
  redirect(NEW_REMITTANCE_HREF);
}
