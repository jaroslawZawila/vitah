import { notFound } from "next/navigation";
import { getSupplierPurchasing } from "../../../../actions/purchase-suppliers";
import { getBankAccounts } from "../../../../actions/remittances";
import BankAccountsPanel from "./BankAccountsPanel";
import SupplierScreen from "./SupplierScreen";

/** Compras › a supplier: its figures, orders across the obras, invoices and payments, and its bank account. */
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
    <div className="flex flex-col gap-[18px]">
      <SupplierScreen purchasing={purchasing} />
      {bank && (
        <BankAccountsPanel
          subcontractorId={id}
          accounts={bank.accounts}
          canWrite={bank.canWrite}
        />
      )}
    </div>
  );
}
