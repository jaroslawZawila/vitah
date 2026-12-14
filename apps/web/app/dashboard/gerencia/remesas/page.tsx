import { notFound } from "next/navigation";
import { getRemittances } from "../../../actions/remittances";
import RemittancesScreen from "./RemittancesScreen";

/** Gerencia › Remesas: the SEPA transfer remittances, newest first. */
export default async function RemittancesPage() {
  const result = await getRemittances();
  if (!result) notFound();
  return <RemittancesScreen remittances={result.remittances} canWrite={result.canWrite} />;
}
