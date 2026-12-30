import { placeOf, type PlacePart, type PlaceTitle } from "./place";

// What a way back leads to, by its address: a list or tab by its name in the menu ("Volver a Facturas"), a record by
// what it is ("Volver al pedido"). A form or a wizard is nowhere to go back to: null.

/** Pages with words of their own: `navigation.to.<key>`. */
export const BACK_RECORDS = [
  "order",
  "hito",
  "claim",
  "chapter",
  "planning",
  "planVersions",
  "costs",
  "milestones",
  "issues",
  "photos",
  "quote",
  "invoice",
  "supplier",
  "remittance",
  "customer",
  "company",
  "worker",
] as const;
export type BackRecord = (typeof BACK_RECORDS)[number];

/** A record or page of its own; a place of the menu, by its section's title or its page in the rail; or neither. */
export type BackPlace = { record: BackRecord } | { title: PlaceTitle } | { part: PlacePart } | null;

/** What ends the address of a form or a wizard. */
const FORMS = new Set(["new", "nuevo", "nueva", "editar", "modificado"]);

/** Addresses (a segment `*` is an id), most specific first. */
const PAGES: [pattern: string, record: BackRecord][] = [
  ["projects/*/compras/*", "order"],
  ["projects/*/payments/*", "hito"],
  ["projects/*/garantia/*", "claim"],
  ["projects/*/obra/avance/*", "chapter"],
  ["projects/*/obra/planificacion/versiones", "planVersions"],
  ["projects/*/obra/planificacion", "planning"],
  ["projects/*/obra/costes", "costs"],
  ["projects/*/obra/hitos", "milestones"],
  ["projects/*/obra/incidencias", "issues"],
  ["projects/*/obra/fotos", "photos"],
  ["compras/ofertas/*", "quote"],
  ["compras/facturas/*", "invoice"],
  ["compras/proveedores/*", "supplier"],
  ["gerencia/remesas/*", "remittance"],
  ["ventas/clientes/*", "customer"],
  ["subcontratas/empresas/*", "company"],
  ["subcontratas/trabajadores/*", "worker"],
];

const matches = (pattern: string, segments: string[]) => {
  const parts = pattern.split("/");
  return parts.length === segments.length && parts.every((part, i) => part === "*" || part === segments[i]);
};

/** What the page at an address (a pathname, no query) is called as somewhere to go back to. */
export function backPlaceOf(pathname: string): BackPlace {
  const [root, ...segments] = pathname.split("/").filter(Boolean);
  // The budget's PDF is a viewer, left the way it was opened.
  if (root !== "dashboard" || FORMS.has(segments.at(-1) ?? "") || matches("projects/*/budget/pdf", segments)) return null;
  const page = PAGES.find(([pattern]) => matches(pattern, segments));
  if (page) return { record: page[1] };
  const { title, part } = placeOf(pathname);
  if (title === "portal" || title === "forbidden") return null;
  return part ? { part } : { title };
}
