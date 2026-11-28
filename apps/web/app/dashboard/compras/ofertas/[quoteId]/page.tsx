import { notFound } from "next/navigation";
import { todayInSpain } from "@repo/core/obra-calc";
import { getQuote, getQuoteForm } from "../../../../actions/supplier-quotes";
import QuoteScreen from "./QuoteScreen";

/** A request for an offer: its folder, the offers received and their lines, and its history. */
export default async function QuotePage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const result = await getQuote(quoteId);
  if (!result) notFound();
  const form = result.canRegister ? await getQuoteForm(result.quote.projectId) : null;
  return <QuoteScreen quote={result.quote} form={form} canRegister={result.canRegister} today={todayInSpain()} />;
}
