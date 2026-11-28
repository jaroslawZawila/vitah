import { notFound } from "next/navigation";
import { getInvoice } from "../../../../actions/purchase-invoices";
import InvoiceReviewPanel from "./InvoiceReviewPanel";
import InvoiceScreen from "./InvoiceScreen";

/** Compras › Facturas › an invoice: its review, amounts, payments, PDF versions and history. */
export default async function InvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  const result = await getInvoice(invoiceId);
  if (!result) notFound();
  return (
    <div className="flex flex-col gap-[18px]">
      <InvoiceScreen invoice={result.invoice} canManage={result.canManage} />
      {/* Who records invoices reviews them: `canManage` here is `canKeepPurchases`. */}
      {result.invoice.kind === "invoice" && (
        <InvoiceReviewPanel invoiceId={result.invoice.id} status={result.invoice.approvalStatus} canReview={result.canManage} />
      )}
    </div>
  );
}
