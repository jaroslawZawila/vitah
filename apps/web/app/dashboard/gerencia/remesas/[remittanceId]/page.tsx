import { notFound } from "next/navigation";
import { getRemittance } from "../../../../actions/remittances";
import RemittanceScreen from "./RemittanceScreen";

/** Gerencia › Remesas › one: its XML and its transfers, each confirmed once the bank executed or rejected it. */
export default async function RemittancePage({ params }: { params: Promise<{ remittanceId: string }> }) {
  const { remittanceId } = await params;
  const result = await getRemittance(remittanceId);
  if (!result) notFound();
  return <RemittanceScreen remittance={result.remittance} canWrite={result.canWrite} />;
}
