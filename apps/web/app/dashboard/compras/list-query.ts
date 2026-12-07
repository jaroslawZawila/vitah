import {
  DEFAULT_PAGE_SIZE,
  PURCHASE_INVOICE_GROUPS,
  PURCHASE_FLOW_STAGES,
  PURCHASE_KINDS,
  type InvoiceListQuery,
  type PurchaseFlowQuery,
  type PurchaseFlowStage,
} from "@repo/core/contract";
import { choiceParam, pageParam, param, type SearchParams } from "../../../lib/list-query";
import { COMPANY_PURCHASES_HREF, SUPPLIERS_HREF } from "../projects/[id]/components/purchasing/links";

// Compras' lists keep their filters in the URL: the server filters, counts and
// cuts the page (packages/core), so a list of any length costs one page. Pure:
// what the pages read from the URL, and what they ask core for.

/** Each stage of the flow as the URL spells it (`?etapa=`). */
export const STAGE_PARAMS: Record<PurchaseFlowStage, string> = {
  requested: "solicitada",
  offer_received: "oferta",
  order_pending: "tramitacion",
  ordered: "pedido",
  cancelled: "cancelada",
};
const FLOW_KINDS = ["all", ...PURCHASE_KINDS] as const;

/**
 * Compras' one list (the rail's, and a project's `?vista=compras`):
 * `?etapa=&obra=&proveedor=&tipo=&retraso=1&q=&page=`. On a project, `obra` is the project's own.
 */
export type FlowQuery = {
  stage: "all" | PurchaseFlowStage;
  projectId: string;
  supplierId: string;
  kind: (typeof FLOW_KINDS)[number];
  lateOnly: boolean;
  query: string;
  page: number;
};

export function parseFlowQuery(params: SearchParams): FlowQuery {
  const stage = param(params, "etapa");
  return {
    stage: PURCHASE_FLOW_STAGES.find((key) => STAGE_PARAMS[key] === stage) ?? "all",
    projectId: param(params, "obra"),
    supplierId: param(params, "proveedor"),
    kind: choiceParam(params, "tipo", FLOW_KINDS),
    lateOnly: param(params, "retraso") === "1",
    query: param(params, "q"),
    page: pageParam(params),
  };
}

/** What narrows the list: the same for the page shown and for the CSV of all of it. */
export const flowFilters = (query: FlowQuery): PurchaseFlowQuery => ({
  stage: query.stage,
  projectId: query.projectId,
  supplierId: query.supplierId,
  kind: query.kind,
  late: query.lateOnly ? "1" : "",
  q: query.query,
});

export const flowPage = (query: FlowQuery): PurchaseFlowQuery => ({
  ...flowFilters(query),
  page: query.page,
  limit: DEFAULT_PAGE_SIZE,
});

/** Whether anything narrows the list but the obra a project's list is fixed on (`fixedProject`). */
export const hasFlowFilter = (query: FlowQuery, fixedProject = false) =>
  query.stage !== "all" || query.kind !== "all" || query.lateOnly || [fixedProject ? "" : query.projectId, query.supplierId, query.query].some(Boolean);

/** The old Pedidos list's `?estado=` (order groups) as the stage that holds them. */
const OLD_GROUPS: Record<string, PurchaseFlowStage> = {
  pending: "order_pending",
  open: "ordered",
  done: "ordered",
  cancelled: "cancelled",
};
/** What only the old Pedidos list understood. */
const OLD_PARAMS = ["estado", "desde", "hasta", "vista"];

/**
 * An address of the old company-wide Pedidos list (`/dashboard/compras?estado=&desde=&hasta=`) as the one list's
 * (`?etapa=`), keeping the filters both understand; `?vista=proveedores` (orders by supplier) is Compras ›
 * Proveedores now. Null when the address is already the list's.
 */
export function oldOrdersRedirect(params: SearchParams): string | null {
  if (!OLD_PARAMS.some((name) => param(params, name))) return null;
  if (param(params, "vista") === "proveedores") return SUPPLIERS_HREF;
  const next = new URLSearchParams();
  for (const name of ["obra", "proveedor", "tipo", "retraso", "q"]) {
    const value = param(params, name);
    if (value) next.set(name, value);
  }
  const stage = OLD_GROUPS[param(params, "estado")];
  if (stage) next.set("etapa", STAGE_PARAMS[stage]);
  const text = next.toString();
  return text ? `${COMPANY_PURCHASES_HREF}?${text}` : COMPANY_PURCHASES_HREF;
}

const INVOICE_GROUPS = ["all", ...PURCHASE_INVOICE_GROUPS] as const;

/** Compras › Facturas: `?estado=&obra=&proveedor=&q=&page=`. */
export type InvoicesQuery = {
  group: (typeof INVOICE_GROUPS)[number];
  projectId: string;
  supplierId: string;
  query: string;
  page: number;
};

export function parseInvoicesQuery(params: SearchParams): InvoicesQuery {
  return {
    group: choiceParam(params, "estado", INVOICE_GROUPS),
    projectId: param(params, "obra"),
    supplierId: param(params, "proveedor"),
    query: param(params, "q"),
    page: pageParam(params),
  };
}

export const invoicesPage = (query: InvoicesQuery): InvoiceListQuery => ({
  group: query.group,
  projectId: query.projectId,
  supplierId: query.supplierId,
  q: query.query,
  page: query.page,
  limit: DEFAULT_PAGE_SIZE,
});

export const hasInvoicesFilter = (query: InvoicesQuery) =>
  query.group !== "all" || [query.projectId, query.supplierId, query.query].some(Boolean);
