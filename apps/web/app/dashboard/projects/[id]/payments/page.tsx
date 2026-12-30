import { notFound } from "next/navigation";
import { getProjectObra } from "../../../../actions/obra";
import HitosScreen from "./HitosScreen";

/** The project's "Payments" tab: the payment hitos H0–H9. */
export default async function ProjectPaymentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getProjectObra(id);
  if (!result) notFound();

  return (
    <HitosScreen
      projectId={id}
      obra={result.obra}
      canManage={result.canManage}
    />
  );
}
