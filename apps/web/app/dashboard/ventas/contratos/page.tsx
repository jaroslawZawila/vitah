import { notFound } from "next/navigation";
import { getContracts } from "../../../actions/contracts";
import ContractsScreen from "./ContractsScreen";

/** Ventas › Contratos: every obra with an accepted revision or a contract, and its contract. */
export default async function ContractsPage() {
  const result = await getContracts();
  if (!result) notFound();
  return <ContractsScreen items={result.list.items} canWrite={result.canWrite} />;
}
