// Part of @repo/core/contract (../contract.ts re-exports it): shared with the
// mobile app and browser code, so it never imports server-only code or zod.

// ─── Ventas › Contratos ──────────────────────────────────────────────────────
// The contract with the client, generated as a Word document from the revision the técnico marked as accepted
// (Proyectos › Presupuestos): one per accepted revision. Its Word is edited outside and uploaded again as a new
// version; the copy signed by both parties is uploaded too, and Administración confirms both signatures before it
// is «Firmado». Nothing is replaced or deleted; a later revision never changes it (annexes do). Web-only.

export const SALES_CONTRACT_STATUSES = ["pending_signature", "signed"] as const;
export type SalesContractStatus = (typeof SALES_CONTRACT_STATUSES)[number];
export const SALES_CONTRACT_FILE_KINDS = ["word", "signed", "annex"] as const;
export type SalesContractFileKind = (typeof SALES_CONTRACT_FILE_KINDS)[number];

/** What the list shows of an obra: «Pendiente de generar» is `contract: null` with an accepted revision. */
export type ContractListItem = {
  projectId: string;
  projectRef: string;
  address: string;
  clientName: string | null;
  /** The accepted revision now; null when the obra has none (the contract can't be generated). */
  accepted: {
    revisionId: string;
    number: number;
    acceptedOn: string | null;
    amountCents: number;
  } | null;
  contract: {
    id: string;
    revisionNumber: number;
    status: SalesContractStatus;
    amountCents: number;
    createdAt: string;
  } | null;
};

/** GET /api/v1/sales/contracts */
export type ContractList = { items: ContractListItem[] };

export type SalesContractFile = {
  id: string;
  kind: SalesContractFileKind;
  version: number;
  /** In force: the newest Word and the newest signed copy (older ones are history); every annex. */
  current: boolean;
  filename: string;
  sizeBytes: number;
  note: string | null;
  uploadedBy: string | null;
  uploadedAt: string;
};

/** GET /api/v1/sales/contracts/:contractId */
export type SalesContractDetail = {
  id: string;
  projectId: string;
  projectRef: string;
  address: string;
  clientName: string | null;
  revisionNumber: number;
  status: SalesContractStatus;
  amountCents: number;
  signedCheckedBy: string | null;
  signedCheckedAt: string | null;
  createdAt: string;
  /** The Word versions, then the signed copies, then the annexes; the newest of each kind first. */
  files: SalesContractFile[];
  /** The accepted revision's payment hitos, as the contract lists them. */
  hitos: { code: string; name: string; pctBp: number; amountCents: number }[];
};
