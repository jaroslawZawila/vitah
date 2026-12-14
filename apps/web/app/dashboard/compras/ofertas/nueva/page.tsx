import { notFound } from "next/navigation";
import { todayInSpain } from "@repo/core/obra-calc";
import { forbidden } from "@/lib/access";
import { getProjects } from "../../../../actions/projects";
import { getNewQuoteForm } from "../../../../actions/purchase-flow";
import { toObraOptions } from "../../../projects/components/obra-options";
import NewQuoteScreen from "./NewQuoteScreen";

/** Compras › Nueva solicitud de oferta (Administración, admins), on the obra of `?obra=` or one picked on top. */
export default async function NewQuotePage({ searchParams }: { searchParams: Promise<{ obra?: string }> }) {
  const { obra } = await searchParams;
  const [form, options] = await Promise.all([getNewQuoteForm(obra), getProjects().then(toObraOptions)]);
  if (!form) notFound();
  if (!form.canQuote) forbidden();
  // An obra the list doesn't hold (deleted, another tenant's, a stale link) is none picked.
  const projectId = obra && options.some((o) => o.id === obra) ? obra : null;
  return (
    <NewQuoteScreen
      projectId={projectId}
      options={options}
      suppliers={projectId ? form.suppliers : null}
      chapters={form.chapters}
      today={todayInSpain()}
    />
  );
}
