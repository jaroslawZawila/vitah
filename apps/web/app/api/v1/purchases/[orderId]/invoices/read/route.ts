import { invoiceExtractionService } from "@repo/core";
import { readForm, withContext } from "../../../../../../../lib/api";

// POST /api/v1/purchases/:orderId/invoices/read multipart { file (the invoice's PDF, ≤ 4 MB) } → InvoiceProposal:
// what the automatic reading found (null where the PDF doesn't say), for a person to check. Nothing is saved.

type Params = { params: Promise<{ orderId: string }> };

export async function POST(request: Request, { params }: Params) {
  const { orderId } = await params;
  return withContext(request, async (ctx) =>
    invoiceExtractionService.readInvoicePdf(ctx, orderId, (await readForm(request)).file),
  );
}
