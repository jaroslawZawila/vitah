import { notFound } from "next/navigation";
import { todayInSpain } from "@repo/core/obra-calc";
import { getProjectHito } from "../../../../../actions/obra";
import HitoScreen from "./HitoScreen";

/** A payment hito: its invoice, state in Ventas and payments, and their history. A hito that isn't there is "No encontrado". */
export default async function ProjectHitoPage({
  params,
}: {
  params: Promise<{ id: string; hitoId: string }>;
}) {
  const { id, hitoId } = await params;
  const result = await getProjectHito(id, hitoId);
  if (!result) notFound();
  const { events, payments, ...hito } = result.hito;

  return (
    <HitoScreen
      projectId={id}
      hito={hito}
      payments={payments}
      events={events}
      today={todayInSpain()}
      canManage={result.canManage}
      canBill={result.canBill}
    />
  );
}
