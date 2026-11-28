import { notFound } from "next/navigation";
import { getContract } from "../../../../actions/contracts";
import ContractScreen from "./ContractScreen";

/** A contract: its Word versions, the signed copy, the annexes, the signature check and the revision's hitos. */
export default async function ContractPage({ params }: { params: Promise<{ contractId: string }> }) {
  const { contractId } = await params;
  const result = await getContract(contractId);
  if (!result) notFound();
  return <ContractScreen contract={result.contract} canWrite={result.canWrite} />;
}
