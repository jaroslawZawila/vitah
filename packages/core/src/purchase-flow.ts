import {
  db,
  projects,
  purchaseOrderLines,
  purchaseOrders,
  sql,
  subcontractors,
  supplierOfferLines,
  supplierOffers,
  supplierQuotes,
  type SQL,
} from "@repo/db";
import type { Ctx } from "./context";
import {
  PURCHASE_FLOW_STAGES,
  isOpenOrder,
  statusesOf,
  type PurchaseFlow,
  type PurchaseFlowQuery,
  type PurchaseFlowRow,
  type PurchaseFlowStage,
  type PurchaseKind,
  type PurchaseStatus,
} from "./contract";
import { parse } from "./inputs/fields";
import { purchaseFlowSchema } from "./inputs/purchase-flow";
import { todayInSpain } from "./obra-calc";
import { MAX_ALL_ROWS, filterText, pageWindow, pagingOf, searchPattern } from "./paging";
import { projectList } from "./purchasing";
import { orderLabelSql } from "./sql-labels";

// ─── Compras as one flow (CV-02) ─────────────────────────────────────────────
// One list for what used to be three (Solicitudes de oferta, Pedidos and the
// old internal Solicitudes): each purchase is one row at its stage.
//   - A request for an offer (supplier_quotes) is a row until an offer of it
//     is approved: Solicitada while no offer waits (or cancelled), Oferta
//     recibida while one or more do. Once one is approved, its order is the
//     row; offers of the same request still waiting keep the request's row.
//   - Every order (purchase_orders), made from an offer or by hand: pending is
//     «Pedido en tramitación», cancelled is cancelled, anything else «Pedido»
//     with its own status.
// Built in SQL as one union, filtered, counted and cut there: a page costs a
// fixed four statements, sent at once (the page, the counts by stage, the
// suppliers and the obras for the filters), however many rows the tenant has.
// Deleted obras' rows are left out. Read-only, all staff; web-only.
// ─────────────────────────────────────────────────────────────────────────────

/** As ./control-calc's `lateDays`: a material order placed and not yet delivered. */
const OPEN_MATERIAL = statusesOf("material").filter(isOpenOrder);

/** Every purchase of the tenant, one row each (see above). Dates as text (YYYY-MM-DD). */
function flowRows(tenantId: string, today: string): SQL {
  const open = sql.join(
    OPEN_MATERIAL.map((status) => sql`${status}`),
    sql`, `,
  );
  return sql`
    select 'quote' as source, q.id, q.project_id, p.ref as project_ref, q.kind, q.subcontractor_id,
      s.legal_name as supplier_name, q.subject_code || ' · ' || q.subject as subject, q.id as quote_id,
      null::text as offer_code, null::integer as order_number, null::text as order_status,
      case when f.received > 0 then 'offer_received' when q.status = 'cancelled' then 'cancelled' else 'requested' end as stage,
      f.received::integer as offers, f.latest_offer_id, q.requested_on::text as requested_on,
      (case when q.status = 'cancelled' and f.received = 0 then q.updated_at::date else coalesce(f.received_on, q.requested_on) end)::text as stage_on,
      null::integer as late_days, q.created_at
    from ${supplierQuotes} q
    join ${projects} p on p.id = q.project_id
    join ${subcontractors} s on s.id = q.subcontractor_id
    left join lateral (
      -- Per request, by its index: only the requests the filters keep are read. Always one row (counts of 0).
      select
        count(*) filter (where o.status = 'received') as received,
        count(*) filter (where o.status = 'approved') as approved,
        max(o.received_on) filter (where o.status = 'received') as received_on,
        (array_agg(o.id order by o.sequence desc) filter (where o.status = 'received'))[1] as latest_offer_id
      from ${supplierOffers} o
      where o.quote_id = q.id
    ) f on true
    where q.tenant_id = ${tenantId} and p.deleted_at is null
      and (f.received > 0 or f.approved = 0)
    union all
    select 'order', po.id, po.project_id, p.ref, po.kind, po.subcontractor_id,
      s.legal_name, po.description, o.quote_id,
      o.code, po.number, po.status,
      case po.status when 'pending' then 'order_pending' when 'cancelled' then 'cancelled' else 'ordered' end,
      0, null::text, q.requested_on::text,
      coalesce(po.ordered_on, po.created_at::date)::text,
      case when po.kind = 'material' and po.status in (${open}) and po.expected_on < ${today}::date
        then ${today}::date - po.expected_on end,
      po.created_at
    from ${purchaseOrders} po
    join ${projects} p on p.id = po.project_id
    join ${subcontractors} s on s.id = po.subcontractor_id
    left join ${supplierOffers} o on o.order_id = po.id
    left join ${supplierQuotes} q on q.id = o.quote_id
    where po.tenant_id = ${tenantId} and p.deleted_at is null`;
}

type FlowFilters = {
  stage: PurchaseFlowStage | null;
  projectId: string | null;
  supplierId: string | null;
  kind: PurchaseKind | null;
  late: boolean;
  pattern: string | null;
};

function readFilters(query: PurchaseFlowQuery): FlowFilters {
  const { stage, kind, late } = parse(purchaseFlowSchema, query);
  return {
    stage: stage === "all" ? null : stage,
    kind: kind === "all" ? null : kind,
    late,
    projectId: filterText(query.projectId),
    supplierId: filterText(query.supplierId),
    pattern: searchPattern(query.q),
  };
}

/** The filters as a where clause on the `flow` rows; `withStage` false leaves the stage out (its counts). */
function flowWhere(f: FlowFilters, withStage = true): SQL {
  const parts: SQL[] = [sql`true`];
  if (withStage && f.stage) parts.push(sql`stage = ${f.stage}`);
  if (f.projectId) parts.push(sql`project_id = ${f.projectId}`);
  if (f.supplierId) parts.push(sql`subcontractor_id = ${f.supplierId}`);
  if (f.kind) parts.push(sql`kind = ${f.kind}`);
  if (f.late) parts.push(sql`late_days is not null`);
  if (f.pattern)
    parts.push(
      sql`(project_ref ilike ${f.pattern} or supplier_name ilike ${f.pattern} or subject ilike ${f.pattern}
        or offer_code ilike ${f.pattern} or ${orderLabelSql(sql`order_number`)} ilike ${f.pattern})`,
    );
  return sql.join(parts, sql` and `);
}

type RawRow = {
  source: "quote" | "order";
  id: string;
  project_id: string;
  project_ref: string;
  kind: PurchaseKind;
  subcontractor_id: string;
  supplier_name: string;
  subject: string;
  quote_id: string | null;
  offer_code: string | null;
  order_number: number | null;
  order_status: PurchaseStatus | null;
  stage: PurchaseFlowStage;
  offers: number;
  requested_on: string | null;
  stage_on: string;
  late_days: number | null;
  amount: string | number | null;
};

const toRow = (r: RawRow): PurchaseFlowRow => ({
  source: r.source,
  id: r.id,
  projectId: r.project_id,
  projectRef: r.project_ref,
  stage: r.stage,
  kind: r.kind,
  subcontractorId: r.subcontractor_id,
  supplierName: r.supplier_name,
  subject: r.subject,
  quoteId: r.quote_id,
  offerCode: r.offer_code,
  orderNumber: r.order_number,
  orderStatus: r.order_status,
  offers: r.offers,
  // Summed in bigint: postgres.js reads it as text.
  amountCents: r.amount === null ? null : Number(r.amount),
  requestedOn: r.requested_on,
  stageOn: r.stage_on,
  lateDays: r.late_days,
});

const ORDER = sql`stage_on desc, created_at desc, id desc`;

/** The rows `filters` keep, the most recent stage first, `limit` of them from `offset`, each with its amount. */
function pageRows(tenantId: string, today: string, filters: FlowFilters, limit: number, offset = 0) {
  return db.execute<RawRow>(sql`
    with flow as (${flowRows(tenantId, today)})
    select page.*,
      case when page.source = 'order'
        then (select coalesce(sum(l.amount_cents), 0) from ${purchaseOrderLines} l where l.order_id = page.id)
        else (select sum(l.amount_cents) from ${supplierOfferLines} l where l.offer_id = page.latest_offer_id)
      end as amount
    from (select * from flow where ${flowWhere(filters)} order by ${ORDER} limit ${limit} offset ${offset}) page
    order by ${ORDER}`);
}

/** The suppliers with a request or an order on a live obra (`projectId`'s only, when given), for the filter. */
function flowSuppliers(tenantId: string, projectId: string | null) {
  const onObra = projectId ? sql`and p.id = ${projectId}` : sql``;
  return db.execute<{ id: string; name: string }>(sql`
    select s.id, s.legal_name as name from ${subcontractors} s
    where s.tenant_id = ${tenantId} and (
      exists (select 1 from ${purchaseOrders} po join ${projects} p on p.id = po.project_id
        where po.subcontractor_id = s.id and p.deleted_at is null ${onObra})
      or exists (select 1 from ${supplierQuotes} q join ${projects} p on p.id = q.project_id
        where q.subcontractor_id = s.id and p.deleted_at is null ${onObra}))
    order by s.legal_name, s.id`);
}

/**
 * The tenant's purchases as one flow (see above): a page (`?page`, `?limit`; without either, all of them up to
 * MAX_UNPAGED, as the other lists), narrowed by `stage`, `projectId`, `supplierId`, `kind`, `late`, `q`;
 * `stageCounts` count every stage under the other filters, for the whole set. A stage or kind not known is
 * `invalid_input` (400); a page that isn't one, `invalid_page`.
 */
export async function listPurchaseFlow(ctx: Ctx, query: PurchaseFlowQuery = {}): Promise<PurchaseFlow> {
  const today = todayInSpain();
  const window = pageWindow(query);
  const filters = readFilters(query);

  const [page, counts, suppliers, projectRows] = await Promise.all([
    pageRows(ctx.tenantId, today, filters, window.limit, window.offset),
    db.execute<{ stage: PurchaseFlowStage; count: number }>(sql`
      with flow as (${flowRows(ctx.tenantId, today)})
      select stage, count(*)::integer as count from flow where ${flowWhere(filters, false)} group by stage`),
    flowSuppliers(ctx.tenantId, filters.projectId),
    projectList(ctx.tenantId),
  ]);

  const stageCounts = Object.fromEntries([["all", 0], ...PURCHASE_FLOW_STAGES.map((s) => [s, 0])]) as PurchaseFlow["stageCounts"];
  for (const { stage, count } of counts) {
    stageCounts[stage] = count;
    stageCounts.all += count;
  }
  return {
    rows: [...page].map(toRow),
    paging: pagingOf(window, filters.stage ? stageCounts[filters.stage] : stageCounts.all),
    stageCounts,
    suppliers: [...suppliers],
    projects: projectRows,
    today,
  };
}

/**
 * Every row `filters` keep, however many (the CSV export), in one statement: no counts, suppliers or obras. Past
 * `MAX_ALL_ROWS` it fails loudly rather than export a part (as `allPages` does for the other lists).
 */
export async function listAllPurchaseFlow(ctx: Ctx, filters: Omit<PurchaseFlowQuery, "page" | "limit"> = {}): Promise<PurchaseFlowRow[]> {
  const rows = await pageRows(ctx.tenantId, todayInSpain(), readFilters(filters), MAX_ALL_ROWS + 1);
  if (rows.length > MAX_ALL_ROWS) throw new Error(`The list has more than the ${MAX_ALL_ROWS} rows that are read whole`);
  return [...rows].map(toRow);
}
