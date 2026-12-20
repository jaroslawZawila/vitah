// Where in the portal an address is, for the top bar and the browser tab: the one place that
// knows it, so a new section is named or, until it is added here, gets the neutral "Portal",
// never another section's title.

/** A section's title: `topbar.titles.<key>`. */
export type PlaceTitle =
  | "portal"
  | "projects"
  | "newProject"
  | "project"
  | "clients"
  | "users"
  | "subcontractors"
  | "purchases"
  | "sales"
  | "management"
  | "deleted"
  | "officeContact"
  | "forbidden";

/** A project's tabs in the rail's order, by their path under the project ("" is General). */
export const PROJECT_TABS = [
  { key: "general", path: "" },
  { key: "budget", path: "/budget" },
  { key: "obra", path: "/obra" },
  { key: "purchases", path: "/compras" },
  { key: "payments", path: "/payments" },
  { key: "documents", path: "/documents" },
  { key: "warranty", path: "/garantia" },
] as const;

type ProjectTab = (typeof PROJECT_TABS)[number]["key"];

/** The page within its section, as the rail names it: `sidebar.<key>`. */
export type PlacePart =
  | `projectTabs.${ProjectTab}`
  | `purchaseTabs.${"flow" | "invoices" | "suppliers"}`
  | `managementTabs.${"payments" | "remittances"}`
  | `subcontractorTabs.${"companies" | "workers"}`
  | `salesTabs.${"invoices" | "contracts" | "customers"}`;

export type Place = { title: PlaceTitle; part?: PlacePart };

/** A project's tab by its first path segment, none for General (`photos` is the old address of Obra › Fotos). */
function projectTab(segment: string | undefined): PlacePart | undefined {
  if (segment === "photos") return "projectTabs.obra";
  const path = segment === undefined ? "" : `/${segment}`;
  const tab = PROJECT_TABS.find((t) => t.path === path);
  return tab && `projectTabs.${tab.key}`;
}

/** Gerencia's pages by their path. */
const MANAGEMENT_TABS: Record<string, PlacePart> = {
  pagos: "managementTabs.payments",
  remesas: "managementTabs.remittances",
};

/** Compras' pages by their path; a request for an offer (`ofertas/…`) belongs to the one list (CV-02), as the old Solicitudes do. */
const PURCHASE_TABS: Record<string, PlacePart> = {
  ofertas: "purchaseTabs.flow",
  solicitudes: "purchaseTabs.flow",
  facturas: "purchaseTabs.invoices",
  proveedores: "purchaseTabs.suppliers",
};

const SUBCONTRACTOR_TABS: Record<string, PlacePart> = {
  empresas: "subcontractorTabs.companies",
  trabajadores: "subcontractorTabs.workers",
};

const SALES_TABS: Record<string, PlacePart> = {
  facturas: "salesTabs.invoices",
  contratos: "salesTabs.contracts",
  clientes: "salesTabs.customers",
};

/** Sections with no pages of their own to name (`clients` is Clientes' old address, now Ventas › Clientes). */
const SECTIONS: Record<string, PlaceTitle> = {
  clients: "clients",
  users: "users",
  eliminados: "deleted",
  contacto: "officeContact",
  forbidden: "forbidden",
};

const own = <T>(map: Record<string, T>, key: string | undefined) =>
  key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;

/** The place a dashboard address (a pathname, no query) is in. */
export function placeOf(pathname: string): Place {
  const [root, section, first, second] = pathname.split("/").filter(Boolean);
  if (root !== "dashboard") return { title: "portal" };
  switch (section) {
    case undefined:
    case "projects":
      // The old company-wide Presupuestos and Compras lists now redirect to the project list.
      if (first === undefined || first === "presupuestos" || first === "compras") return { title: "projects" };
      if (first === "new") return { title: "newProject" };
      return { title: "project", part: projectTab(second) };
    case "compras": {
      // Pagos and Remesas moved to Gerencia: their old addresses here redirect there, and are named as it.
      const moved = own(MANAGEMENT_TABS, first);
      if (moved) return { title: "management", part: moved };
      return { title: "purchases", part: first === undefined ? "purchaseTabs.flow" : own(PURCHASE_TABS, first) };
    }
    case "subcontratas":
      return { title: "subcontractors", part: own(SUBCONTRACTOR_TABS, first) };
    case "gerencia":
      return { title: "management", part: own(MANAGEMENT_TABS, first) };
    case "ventas":
      return { title: "sales", part: own(SALES_TABS, first) };
    default:
      return { title: own(SECTIONS, section) ?? "portal" };
  }
}
