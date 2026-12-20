import type { CustomerOption } from "@repo/core/contract";
import type { StepProps } from "../../components/wizard/types";

// Everything the new-project flow collects. Future steps (style, finishes, …)
// add their fields here and to createProject in packages/core.
export type ProjectDraft = {
  ref: string;
  address: string;
  /** YYYY-MM-DD, or "" when not set. */
  startDate: string;
  /** YYYY-MM-DD, or "" when not set. */
  completionDate: string;
  /** Its customer (Ventas › Clientes), or "" for none: their app account, if any, sees the home. */
  customerId: string;
};

export const EMPTY_PROJECT_DRAFT: ProjectDraft = {
  ref: "",
  address: "",
  startDate: "",
  completionDate: "",
  customerId: "",
};

/** Data loaded on the server for the flow's steps. */
export type ProjectFlowOptions = {
  /** Admins and managers (Administración's roles): whether the customer step is shown. */
  canAssignClient: boolean;
  /** The tenant's customers, for the customer step. */
  clients: CustomerOption[];
};

export type ProjectStepProps = StepProps<ProjectDraft, ProjectFlowOptions>;
