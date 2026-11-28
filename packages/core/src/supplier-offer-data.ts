import { and, eq, supplierOffers, supplierQuoteEvents } from "@repo/db";
import type { Ctx } from "./context";
import type { Tx } from "./project-client";

// What ./purchasing needs of the offers without importing ./supplier-quotes (which imports it): the history line,
// and giving an approval back when its order is cancelled.

export async function logQuoteEvent(
  run: Tx,
  ctx: Ctx,
  quoteId: string,
  offerId: string | null,
  action: string,
  detail: Record<string, unknown>,
  note: string | null = null,
) {
  await run.insert(supplierQuoteEvents).values({
    tenantId: ctx.tenantId,
    quoteId,
    offerId,
    action,
    detail,
    note,
    userId: ctx.userId,
  });
}

/**
 * In `tx`, when an order is cancelled: the offer approved into it (if any) is received again and unlinked, so the
 * técnico can approve it, or another, again. The approval stays in the history.
 */
export async function reopenOfferOf(tx: Tx, ctx: Ctx, order: { id: string; number: number }) {
  const [offer] = await tx
    .update(supplierOffers)
    .set({
      status: "received",
      orderId: null,
      approvedById: null,
      approvedAt: null,
    })
    .where(
      and(
        eq(supplierOffers.orderId, order.id),
        eq(supplierOffers.tenantId, ctx.tenantId),
        eq(supplierOffers.status, "approved"),
      ),
    )
    .returning({ id: supplierOffers.id, quoteId: supplierOffers.quoteId });
  if (offer)
    await logQuoteEvent(tx, ctx, offer.quoteId, offer.id, "approval_reopened", {
      orderId: order.id,
      number: order.number,
    });
}
