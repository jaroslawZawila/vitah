import { redirect } from "next/navigation";
import { hrefWithQuery, type SearchParams } from "../../../../lib/list-query";
import { PAYMENTS_HREF } from "../../projects/[id]/components/purchasing/links";

/** The old Compras › Pagos: the payments are in Gerencia now, where this address goes with its page. */
export default async function OldPaymentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  redirect(hrefWithQuery(PAYMENTS_HREF, await searchParams));
}
