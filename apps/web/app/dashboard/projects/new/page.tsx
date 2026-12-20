import { canAdminister, canEdit } from "@repo/core";
import { forbidden, requireSession } from "@/lib/access";
import { getCustomerOptions } from "../../../actions/customers";
import type { ProjectFlowOptions } from "./draft";
import NewProjectScreen from "./NewProjectScreen";

export default async function NewProjectPage() {
  const ctx = await requireSession();
  // Viewers can't create projects (core refuses too).
  if (!canEdit(ctx.role)) forbidden();
  const canAssignClient = canAdminister(ctx.role);
  const options: ProjectFlowOptions = {
    canAssignClient,
    clients: canAssignClient ? await getCustomerOptions() : [],
  };
  return <NewProjectScreen options={options} />;
}
