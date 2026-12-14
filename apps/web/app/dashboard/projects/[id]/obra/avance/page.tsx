import { redirect } from "next/navigation";
import { hrefWithQuery, type SearchParams } from "../../../../../../lib/list-query";
import { planningHref } from "../../components/planning/links";

/** The old Obra › Avance: merged into Planificación, where its chapters and their start and finish now are. */
export default async function ObraProgressPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  redirect(hrefWithQuery(planningHref(id), query));
}
