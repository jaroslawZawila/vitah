import { z } from "zod";
import { requirePurchaseClerk, type Ctx } from "./context";
import { aiLimitReached } from "./ai-limit";
import { ClaudeError, MODELS, structuredCall, type ContentBlock } from "./budget-ai/claude";
import type { InvoiceProposal } from "./contract";
import { fail } from "./obra-data";
import { isCalendarDate } from "./calendar";
import { normalizeIdNumber } from "./contract";
import { requirePdf } from "./documents";
import { requireOrder } from "./purchasing";

// ─── Reading a supplier's invoice (Word §2.3) ────────────────────────────────
// Administración uploads the invoice's PDF on the invoice form and Claude (Haiku, the purchase checker's model)
// proposes what it reads: number, dates, base, VAT, total, the supplier's tax id. It is a proposal only: it fills
// the form, a person checks every field before saving, and nothing is stored here. What the PDF doesn't say is left
// empty, never guessed. Within the tenant's monthly AI limit; each call is in `ai_usage` (`purchase.extract`).
// ─────────────────────────────────────────────────────────────────────────────

const SYSTEM = `Eres un asistente que lee facturas de proveedores de una constructora española.
Devuelve solo lo que el documento dice de forma explícita. Si un dato no aparece o no se lee con seguridad, devuélvelo como null: nunca lo deduzcas ni lo inventes.
Importes en céntimos de euro (enteros). Fechas en formato AAAA-MM-DD. El tipo de IVA en porcentaje (21, 10, 4, 0) o null; "inversión del sujeto pasivo" se indica con reverseCharge true.`;

const ANSWER = z.object({
  number: z.string().nullable(),
  issuedOn: z.string().nullable(),
  dueOn: z.string().nullable(),
  baseCents: z.number().int().nullable(),
  vatPct: z.number().nullable(),
  reverseCharge: z.boolean(),
  totalCents: z.number().int().nullable(),
  supplierTaxId: z.string().nullable(),
});

const isDay = (value: string | null) => (value && isCalendarDate(value) ? value : null);

/** Body: the invoice's PDF, for an order. → what Claude read, for a person to check; nothing is saved. */
export async function readInvoicePdf(ctx: Ctx, orderId: string, file: unknown): Promise<InvoiceProposal> {
  requirePurchaseClerk(ctx);
  const [order, pdf, limited] = await Promise.all([
    requireOrder(ctx, orderId),
    requirePdf(file),
    aiLimitReached(ctx.tenantId),
  ]);
  if (limited) fail("ai_limit_reached");
  const content: ContentBlock[] = [
    {
      type: "document",
      source: {
        type: "base64",
        media_type: "application/pdf",
        data: Buffer.from(await pdf.arrayBuffer()).toString("base64"),
      },
    },
    { type: "text", text: "Lee esta factura." },
  ];
  try {
    const answer = await structuredCall(
      {
        model: MODELS.checker,
        system: SYSTEM,
        content,
        schema: ANSWER,
        maxTokens: 2_000,
        fallback: false,
      },
      {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        projectId: order.projectId,
        generationId: null,
        purpose: "purchase.extract",
      },
    );
    const vatKind = answer.reverseCharge
      ? "reverse_charge"
      : answer.vatPct === 21
        ? "vat21"
        : answer.vatPct === 10
          ? "vat10"
          : answer.vatPct === 0
            ? "exempt"
            : null;
    return {
      number: answer.number?.trim().slice(0, 60) || null,
      issuedOn: isDay(answer.issuedOn),
      dueOn: isDay(answer.dueOn),
      baseCents: answer.baseCents !== null && answer.baseCents > 0 ? answer.baseCents : null,
      vatKind,
      totalCents: answer.totalCents !== null && answer.totalCents > 0 ? answer.totalCents : null,
      supplierTaxId: answer.supplierTaxId ? normalizeIdNumber(answer.supplierTaxId).slice(0, 20) || null : null,
    };
  } catch (error) {
    if (error instanceof ClaudeError) fail("unreadable");
    throw error;
  }
}
