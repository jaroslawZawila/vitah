import { countsAsContracted, type PurchaseOrderListItem } from "@repo/core/contract";

// Pure rules of the Compras lists: the totals, the suppliers and the CSV export.

/** What the orders contract: pending and cancelled ones don't add up. */
export const contractedCents = (orders: PurchaseOrderListItem[]) =>
  orders.filter((o) => countsAsContracted(o.status)).reduce((sum, o) => sum + o.amountCents, 0);

/** The suppliers that appear in `orders`, by name. */
export function suppliersOf(orders: { subcontractorId: string; supplierName: string }[]) {
  const names = new Map(orders.map((o) => [o.subcontractorId, o.supplierName]));
  return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * One CSV cell: quoted when it holds a separator, a quote or a line break.
 * Text a spreadsheet would run as a formula (=, +, -, @) gets a leading
 * apostrophe; numbers stay as they are.
 */
const cell = (value: string | number) => {
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * The orders as CSV (`;`-separated, as Spanish spreadsheets expect), with
 * `headings` and each order's cells from `row`.
 */
export function toCsv<T>(headings: string[], items: T[], row: (item: T) => (string | number)[]) {
  return [headings, ...items.map(row)].map((cells) => cells.map(cell).join(";")).join("\r\n");
}
