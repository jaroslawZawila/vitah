import { and, clientProfiles, customers, db, eq, inArray, projects, users } from "@repo/db";
import { customerName, IDENTITY_FIELDS, type BudgetIdentity, type BudgetTexts, type IdentityField } from "./contract";
import { foldAccents } from "./format";
import { projectInTenant, projectsInTenant, type Tx } from "./project-client";

// ─── Budget: the client and the address it names ──────────────────────────────
// The project is the one source of truth for who the client is and where the
// home is: its address, and its customer's name (Ventas › Clientes; else its app client's). A new draft
// (by hand, by the AI, or copied from the revision before) takes both from it
// (`withProjectIdentity`). The draft's own text stays where the project has
// nothing, and where it already names the project's value and says more ("D.
// Andrés Ortega, en calidad de autopromotor…", the plot and the
// province): that difference is deliberate. Any other difference shows on the
// draft (`compareIdentity`), which can then take the project's data
// (`budgetService.takeProjectData`). Nothing is ever written to the project, and
// issued revisions never change: they were given to the client.
// ─────────────────────────────────────────────────────────────────────────────

/** The project's client and address, as the budget's cover should name them; null where it has none. */
export type ProjectIdentity = Pick<BudgetIdentity, "client" | "address">;

const SOURCE = { promoter: "client", site: "address" } as const satisfies Record<IdentityField, keyof ProjectIdentity>;

/** Lower case, without accents, split at anything that is not a letter or a digit. */
const words = (text: string) =>
  foldAccents(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whether a cover `text` names `value`: the same once case, accents,
 * punctuation and spaces are set aside, or every word of it, in its order,
 * among more (a title, a capacity, the plot, the province). The order counts:
 * "Polígono 36, Parcela 812" is not "Polígono 812, Parcela 36".
 */
export function namesValue(text: string, value: string): boolean {
  const wanted = words(value);
  const found = words(text);
  if (wanted.join("") === found.join("")) return true;
  let from = 0;
  return wanted.every((word) => {
    const at = found.indexOf(word, from);
    from = at + 1;
    return at >= 0;
  });
}

const projectValue = (identity: ProjectIdentity, field: IdentityField) => identity[SOURCE[field]]?.trim() || null;

/** Which cover fields differ from the project's data, and which name what the project lacks. */
export function compareIdentity(cover: BudgetTexts["cover"], identity: ProjectIdentity): BudgetIdentity {
  const differs = IDENTITY_FIELDS.filter((field) => {
    const value = projectValue(identity, field);
    return value !== null && !namesValue(cover[field], value);
  });
  const projectLacks = IDENTITY_FIELDS.filter((field) => projectValue(identity, field) === null && cover[field].trim() !== "");
  return { client: projectValue(identity, "promoter"), address: projectValue(identity, "site"), differs, projectLacks };
}

/** The cover with the project's client and address where it doesn't already name them. */
export function withProjectIdentity(cover: BudgetTexts["cover"], identity: ProjectIdentity): BudgetTexts["cover"] {
  const { differs } = compareIdentity(cover, identity);
  return { ...cover, ...Object.fromEntries(differs.map((field) => [field, projectValue(identity, field)!])) };
}

/** The name a project's documents carry: its customer's (Ventas › Clientes), else its app client's profile or account. */
export const clientNameOf = (row: {
  customerFirstName: string | null;
  customerSurnames: string | null;
  firstName: string | null;
  surnames: string | null;
  name: string | null;
}) =>
  customerName({ firstName: row.customerFirstName ?? "", surnames: row.customerSurnames }).trim() ||
  customerName({ firstName: row.firstName ?? "", surnames: row.surnames }).trim() ||
  row.name?.trim() ||
  null;

/** What `clientNameOf` reads, from a project joined to its customer, its app account and that account's profile. */
export const clientNameColumns = {
  customerFirstName: customers.firstName,
  customerSurnames: customers.surnames,
  firstName: clientProfiles.firstName,
  surnames: clientProfiles.surnames,
  name: users.name,
};

/** The project's address and its client's name (its customer's, else the app client's profile, else their account's). */
export async function projectIdentity(tenantId: string, projectId: string, tx: Tx | typeof db = db): Promise<ProjectIdentity> {
  const [row] = await tx
    .select({ address: projects.address, ...clientNameColumns })
    .from(projects)
    .leftJoin(customers, and(eq(customers.id, projects.customerId), eq(customers.tenantId, tenantId)))
    .leftJoin(users, and(eq(users.id, projects.clientUserId), eq(users.tenantId, tenantId)))
    .leftJoin(clientProfiles, eq(clientProfiles.userId, users.id))
    .where(projectInTenant(tenantId, projectId));
  if (!row) return { client: null, address: null };
  return { client: clientNameOf(row), address: row.address.trim() || null };
}

/** `projectIdentity`'s client name for several projects at once (one read). */
export async function projectClientNames(tenantId: string, projectIds: string[]): Promise<Map<string, string | null>> {
  if (projectIds.length === 0) return new Map();
  const rows = await db
    .select({ id: projects.id, ...clientNameColumns })
    .from(projects)
    .leftJoin(customers, and(eq(customers.id, projects.customerId), eq(customers.tenantId, tenantId)))
    .leftJoin(users, and(eq(users.id, projects.clientUserId), eq(users.tenantId, tenantId)))
    .leftJoin(clientProfiles, eq(clientProfiles.userId, users.id))
    .where(and(projectsInTenant(tenantId), inArray(projects.id, projectIds)));
  return new Map(rows.map((row) => [row.id, clientNameOf(row)]));
}
