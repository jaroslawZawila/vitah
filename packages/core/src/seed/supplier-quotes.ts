import { db, eq, supplierQuotes } from "@repo/db";
import type { Ctx } from "../context";
import { addDays, todayInSpain } from "../obra-calc";
import * as purchasing from "../purchasing";
import * as quotes from "../supplier-quotes";

// `pnpm db:seed`: the quote requests of the dev project VTH-26-001, after its
// orders, so Compras' one list (CV-02) shows a purchase before its order: on
// chapters with nothing contracted yet, one request still waiting for an offer
// and one with an offer received for the técnico to approve. Saved without
// their PDF and e-mail (the "save anyway" flag): the seed stores no files.
// They replace the old internal purchase requests, retired with their approval
// circuit (CV-07).

/** Seeds the project's quote requests once; returns how many it created. `ctx` is an admin's. */
export async function seedSupplierQuotes(ctx: Ctx, projectId: string) {
  const existing = await db.query.supplierQuotes.findFirst({
    where: eq(supplierQuotes.projectId, projectId),
    columns: { id: true },
  });
  if (existing) return 0;

  const today = todayInSpain();
  const [form, suppliers] = await Promise.all([purchasing.getPurchaseForm(ctx, projectId), quotes.listQuoteSuppliers(ctx)]);
  const open = form.chapters
    .filter((c) => c.state === "pending")
    .map((c) => ({ chapter: c, line: c.lines.find((l) => l.contractedCents === 0) }))
    .filter((c) => c.line !== undefined);
  const [first, second] = open;
  const [material] = suppliers.filter((s) => s.suppliesOnly);
  const [company] = suppliers.filter((s) => !s.suppliesOnly);
  if (!first || !second || !material || !company) return 0;

  await quotes.createQuote(ctx, projectId, {
    subcontractorId: material.id,
    kind: "material",
    subjectCode: "MAT",
    subject: `Material del capítulo ${first.chapter.code}: ${first.chapter.name}`,
    requestedOn: addDays(today, -3),
    notes: "Pedir muestras antes de cerrar el pedido.",
    saveIncomplete: true,
  });
  const { quoteId } = await quotes.createQuote(ctx, projectId, {
    subcontractorId: company.id,
    kind: "subcontract",
    subjectCode: "SUB",
    subject: `Subcontrato de ${second.chapter.name}`,
    requestedOn: addDays(today, -12),
    saveIncomplete: true,
  });
  await quotes.registerOffer(ctx, quoteId, {
    receivedOn: addDays(today, -4),
    lines: [{ lineageId: second.line!.lineageId, amountCents: Math.max(100, Math.round(second.line!.costCents * 0.95)) }],
  });
  return 2;
}
