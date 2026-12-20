// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

// ─── Ventas › Clientes ───────────────────────────────────────────────────────
// The person (or company) buying the home: one record per customer, numbered CLI001…, that budgets, contracts and
// hito invoices name. Kept by Administración (admins, managers and Administración write; any staff reads, a
// viewer with the tax id masked). Not a login: a customer may have an app account (their homes then show in the
// client's app), set up from their page by an admin. Never deleted; every change is kept in its history.

/** "CLI007" for customer number 7. */
export const customerCode = (number: number) =>
  `CLI${String(number).padStart(3, "0")}`;

/** The name a document carries: first name and surnames (a company: its name). */
export const customerName = (c: {
  firstName: string;
  surnames: string | null;
}) => [c.firstName, c.surnames].filter(Boolean).join(" ");

/** The fields of a customer's record, as kept. */
export const CUSTOMER_FIELDS = [
  "firstName",
  "surnames",
  "taxId",
  "email",
  "phone",
  "address",
  "postalCode",
  "city",
  "province",
] as const;
export type CustomerField = (typeof CUSTOMER_FIELDS)[number];

/** A customer's app account, as their page shows it. */
export type CustomerAppAccount = {
  userId: string;
  email: string;
  active: boolean;
  /** When they asked in the app for the account to be deleted (ISO), else null. */
  deletionRequestedAt: string | null;
};

/** A customer as Ventas › Clientes lists them (GET /api/v1/customers). */
export type CustomerListItem = {
  id: string;
  number: number;
  /** CLI001. */
  code: string;
  firstName: string;
  surnames: string | null;
  /** NIF/NIE/CIF; masked for viewers. */
  taxId: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  /** Their homes, the projects that name them. */
  projects: { id: string; ref: string }[];
  /** Whether they have an app account, and whether it is open. */
  app: "none" | "active" | "closed";
};

/** One of the PDFs with the customer's details, as uploaded (none replaced nor deleted). */
export type CustomerFile = {
  id: string;
  filename: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
};

/** One entry of a customer's history, newest first. */
export type CustomerEvent = {
  id: string;
  at: string;
  userName: string | null;
} & (
  | { action: "created"; detail: { from?: "app_account" } }
  /** Each field changed, before and after (a tax id masked for viewers). */
  | {
      action: "updated";
      detail: {
        changes: Partial<
          Record<CustomerField, { from: string | null; to: string | null }>
        >;
      };
    }
  | { action: "file_added"; detail: { filename: string; sizeBytes: number } }
  | { action: "app_account_linked"; detail: { email: string } }
);
export type CustomerEventAction = CustomerEvent["action"];

/** GET /api/v1/customers/:id: the whole record. */
export type CustomerDetail = CustomerListItem & {
  address: string | null;
  postalCode: string | null;
  province: string | null;
  createdAt: string;
  appAccount: CustomerAppAccount | null;
  files: CustomerFile[];
  events: CustomerEvent[];
  /** Admins, managers and Administración keep the record. */
  canEdit: boolean;
  /** Admins set up and manage the app account. */
  canManageApp: boolean;
};

/** A customer offered when picking a project's. */
export type CustomerOption = {
  id: string;
  code: string;
  name: string;
  hasApp: boolean;
};

/** Error codes of the customers service (`{ error: code }` in the API). */
export type CustomerError =
  | "missing_fields"
  | "invalid_input"
  | "invalid_tax_id"
  | "invalid_email"
  | "invalid_phone"
  | "weak_password"
  | "email_exists"
  | "has_app_account"
  | "missing_file"
  | "invalid_file_type"
  | "file_too_large"
  | "customer_not_found"
  | "project_not_found"
  | "not_found"
  | "forbidden";
