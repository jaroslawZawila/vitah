import { notFound } from "next/navigation";
import { getSupplierPurchasing } from "../../../../actions/purchase-suppliers";
import { getBankAccounts } from "../../../../actions/remittances";
import BankAccountsPanel from "./BankAccountsPanel";
import SupplierScreen from "./SupplierScreen";

/** Compras › a supplier: its figures and data, contracts by budget line, documentation, invoices and payments. */
export default async function SupplierPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [purchasing, bank] = await Promise.all([
    getSupplierPurchasing(id),
    getBankAccounts(id),
  ]);
  if (!purchasing) notFound();
  return (
    <SupplierScreen purchasing={purchasing}>
      {bank && (
        <BankAccountsPanel
          subcontractorId={id}
          accounts={bank.accounts}
          canWrite={bank.canWrite}
        />
      )}
    </SupplierScreen>
  );
}
