import { useTranslations } from "next-intl";

/**
 * A money figure is without VAT unless it says otherwise (budget, cost, orders
 * and what is compared with them): those take no mark. The ones that include it
 * (what Administration pays: invoices, payments, what a supplier is owed) say so
 * with this, the portal's one way: "Por pagar · IVA incl.".
 */
export function useVatLabel() {
  const t = useTranslations("vatBasis");
  return (label: string) => t("incl", { label });
}
