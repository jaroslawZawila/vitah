import { notFound } from "next/navigation";
import { getWarrantyClaim } from "../../../../../actions/warranty";
import ClaimScreen from "./ClaimScreen";

/** A warranty claim: what the client sent, staff's answer and its history. A claim that isn't there is "No encontrado". */
export default async function WarrantyClaimPage({ params }: { params: Promise<{ id: string; claimId: string }> }) {
  const { id, claimId } = await params;
  const result = await getWarrantyClaim(id, claimId);
  if (!result) notFound();
  return <ClaimScreen projectId={id} claim={result.claim} canManage={result.canManage} />;
}
