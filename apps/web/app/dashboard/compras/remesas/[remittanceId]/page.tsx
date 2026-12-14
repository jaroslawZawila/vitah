import { redirect } from "next/navigation";
import { remittanceHref } from "../../../projects/[id]/components/purchasing/links";

/** A remittance's old address under Compras: it is in Gerencia now. */
export default async function OldRemittancePage({ params }: { params: Promise<{ remittanceId: string }> }) {
  redirect(remittanceHref((await params).remittanceId));
}
