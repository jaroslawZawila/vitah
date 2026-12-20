import { z } from "zod";
import { EMAIL_PATTERN, MAX_TEXT } from "../input";
import { isValidCif, isValidPersonalId, normalizeIdNumber } from "../contract";
import {
  optionalPhone,
  optionalText,
  requiredText,
  sentText,
  strongPassword,
  type WithIdempotencyKey,
} from "./fields";

// The bodies of ../customers' writes (Ventas › Clientes): a customer's record, created or changed, and the app
// account an admin sets up for them.

const MAX_FIELD = 200;
const MAX_POSTAL_CODE = 10;

/** A NIF, NIE or CIF, normalised (upper case, no separators); null when blank; one that doesn't check is `invalid_tax_id`. */
const taxId = optionalText(MAX_FIELD)
  .transform((value) => (value === null ? null : normalizeIdNumber(value)))
  .refine(
    (value) => value === null || isValidPersonalId(value) || isValidCif(value),
    { error: "invalid_tax_id" },
  );

/** An email to write to (not a login): lower case, null when blank; else `invalid_email`. */
const email = optionalText(MAX_FIELD)
  .transform((value) => value?.toLowerCase() ?? null)
  .refine((value) => value === null || EMAIL_PATTERN.test(value), {
    error: "invalid_email",
  });

const customerFields = {
  firstName: requiredText(MAX_FIELD),
  surnames: optionalText(MAX_FIELD),
  taxId,
  email,
  phone: optionalPhone,
  address: optionalText(MAX_TEXT),
  postalCode: optionalText(MAX_POSTAL_CODE),
  city: optionalText(MAX_FIELD),
  province: optionalText(MAX_FIELD),
};

/** A new customer: a first name (or a company's name) at least. */
export const customerSchema = z.object(customerFields);

/** A customer's changes: any of its fields; a key not sent keeps its value. */
export const customerChangesSchema = customerSchema.partial();

/** The app account an admin sets up for a customer: the email they sign in with and a first password. */
export const customerAppAccountSchema = z.object({
  // Trimmed and lowercased, never cut: a shortened email would be someone else's.
  email: sentText
    .transform((value) => value?.trim().toLowerCase() ?? "")
    .refine((value) => value !== "", { error: "missing_fields" })
    .refine((value) => value.length <= MAX_TEXT && EMAIL_PATTERN.test(value), {
      error: "invalid_email",
    }),
  password: strongPassword,
});

/** A project's customer: one of the tenant's, or null for none. */
export const projectCustomerSchema = z.object({
  customerId: z
    .string({ error: "missing_fields" })
    .trim()
    .min(1, { error: "missing_fields" })
    .nullable(),
});

// ─── What callers send (re-exported by ../contract, types only) ──────────────

/** POST /api/v1/customers, createCustomerAction. */
export type CustomerInput = WithIdempotencyKey & z.input<typeof customerSchema>;
/** PATCH /api/v1/customers/:id, updateCustomerAction. */
export type CustomerChangesInput = z.input<typeof customerChangesSchema>;
/** POST /api/v1/customers/:id/app-account, createCustomerAppAccountAction. */
export type CustomerAppAccountInput = z.input<typeof customerAppAccountSchema>;
/** PUT /api/v1/projects/:id/customer, setProjectCustomerAction. */
export type ProjectCustomerInput = z.input<typeof projectCustomerSchema>;
