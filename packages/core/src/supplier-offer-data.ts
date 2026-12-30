import { and, eq, inArray, ne, purchaseOrderEvents, sql, supplierOfferLines, supplierOffers, supplierQuoteEvents } from "@repo/db";
import type { Ctx } from "./context";
import { fail } from "./obra-data";
import type { Tx } from "./project-client";

// What ./purchasing needs of the offers without importing ./supplier-quotes (which imports it): the history line,
// giving an approval back when its order is cancelled, and taking it again when that order is reactivated.

/** What a quote request's history logs. */
export type QuoteEventAction =
  | "created"
  | "files_added"
  | "offer_registered"
  | "offer_approved"
  | "offer_cancelled"
  | "approval_reopened"
  | "approval_restored"
  | "cancelled";

export async function logQuoteEvent(
  run: Tx,
  ctx: Ctx,
  quoteId: string,
  offerId: string | null,
  action: QuoteEventAction,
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

/**
 * In `tx`, when a cancelled order is set back to an active status: the offer it was made from (its "created" event
 * names it) is approved into it again, so one offer never ends up in two orders nor waiting beside its own order.
 * Refused (`offer_unavailable`) when that offer was approved into another order or cancelled meanwhile, or when one of
 * its lines is now in another approved offer: the order then stays cancelled. An order made by hand has no offer.
 */
export async function relinkOfferOf(tx: Tx, ctx: Ctx, order: { id: string; number: number; projectId: string }) {
  const [made] = await tx
    .select({ offerId: sql<string | null>`${purchaseOrderEvents.detail} ->> 'offerId'` })
    .from(purchaseOrderEvents)
    .where(
      and(
        eq(purchaseOrderEvents.orderId, order.id),
        eq(purchaseOrderEvents.tenantId, ctx.tenantId),
        eq(purchaseOrderEvents.action, "created"),
      ),
    )
    .limit(1);
  const offerId = made?.offerId;
  if (!offerId) return;
  // The same lock as approving an offer: a line can't be approved twice in the obra while this runs.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`offer-approval:${order.projectId}`}))`);
  const [offer] = await tx
    .select()
    .from(supplierOffers)
    .where(and(eq(supplierOffers.id, offerId), eq(supplierOffers.tenantId, ctx.tenantId)))
    .for("update");
  if (!offer) return;
  if (offer.status === "approved" && offer.orderId === order.id) return;
  if (offer.status !== "received") fail("offer_unavailable");
  const lines = await tx
    .select({ lineageId: supplierOfferLines.lineageId })
    .from(supplierOfferLines)
    .where(eq(supplierOfferLines.offerId, offerId));
  if (lines.length > 0) {
    const [taken] = await tx
      .select({ id: supplierOffers.id })
      .from(supplierOffers)
      .innerJoin(supplierOfferLines, eq(supplierOfferLines.offerId, supplierOffers.id))
      .where(
        and(
          eq(supplierOffers.projectId, offer.projectId),
          eq(supplierOffers.status, "approved"),
          ne(supplierOffers.id, offerId),
          inArray(
            supplierOfferLines.lineageId,
            lines.map((l) => l.lineageId),
          ),
        ),
      )
      .limit(1);
    if (taken) fail("offer_unavailable");
  }
  await tx
    .update(supplierOffers)
    .set({ status: "approved", orderId: order.id, approvedById: ctx.userId, approvedAt: new Date() })
    .where(eq(supplierOffers.id, offerId));
  await logQuoteEvent(tx, ctx, offer.quoteId, offerId, "approval_restored", {
    orderId: order.id,
    number: order.number,
  });
}
