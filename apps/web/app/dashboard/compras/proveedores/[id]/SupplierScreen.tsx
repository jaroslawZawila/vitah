"use client";

// Container for a supplier's page in Compras: read-only, it calls no action.
// Its orders, invoices and payments are changed on their own pages; its data
// and documents on its Subcontratas ficha. It keeps the view in the URL: the
// budget lines folded open (`abierto`) and the documentation's filters
// (`obra`, `estado`, `buscar`).

import { useDeferredValue } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  DOC_AVAILABILITY,
  type DocAvailability,
  type SupplierDocumentation as Documentation,
  type SupplierPurchasing,
} from "@repo/core/contract";
import { textMatcher } from "@repo/core/format";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import BackLink from "../../../components/BackLink";
import { openParam, parseOpen, toggleOpen, useUrlState } from "../../../components/useUrlState";
import { COMPANY_PURCHASES_HREF, SUPPLIERS_HREF } from "../../../projects/[id]/components/purchasing/links";
import { companyHref, companyTabHref, editCompanyHref, useRequirementName } from "../../../subcontratas/components/display";
import { InvoiceTable, PaymentTable } from "../../components/InvoiceListViews";
import { SupplierContracts } from "../../components/SupplierContracts";
import { SectionNav, SupplierFigures, SupplierHeading, SupplierProfileCard } from "../../components/SupplierDetailViews";
import { SupplierDocumentation, type DocFilter } from "../../components/SupplierDocumentation";

type View = DocFilter & { open: string[] };

const isAvailability = (value: string | null): value is DocAvailability =>
  (DOC_AVAILABILITY as readonly (string | null)[]).includes(value);

const parseView = (params: URLSearchParams): View => {
  const state = params.get("estado");
  return {
    open: parseOpen(params.get("abierto")) ?? [],
    obra: params.get("obra") || null,
    state: isAvailability(state) ? state : null,
    q: params.get("buscar") ?? "",
  };
};

const viewParams = (view: View) => ({
  abierto: view.open.length ? openParam(view.open) : null,
  obra: view.obra,
  estado: view.state,
  buscar: view.q || null,
});

/** The documentation the filters leave, and each state's count under the obra and the text. */
function useFilteredDocumentation(documentation: Documentation | null, filter: DocFilter) {
  const name = useRequirementName();
  const q = useDeferredValue(filter.q);
  if (!documentation) return null;
  const matches = textMatcher(q);
  // A company's own document counts on every obra it works on; an obra's only on that one. Its workers work on
  // all of its obras.
  const documents = documentation.documents.filter(
    (row) =>
      (!filter.obra || row.projectId === null || row.projectId === filter.obra) &&
      matches(name(row.requirementId)),
  );
  const workers = documentation.workers.filter((worker) => matches(worker.name));
  const stateCounts = { all: documents.length + workers.length, available: 0, pending: 0, expired: 0 };
  for (const row of [...documents, ...workers]) stateCounts[row.availability] += 1;
  const inState = (row: { availability: DocAvailability }) => !filter.state || row.availability === filter.state;
  return { documents: documents.filter(inState), workers: workers.filter(inState), stateCounts };
}

export default function SupplierScreen({
  purchasing,
  children,
}: {
  purchasing: SupplierPurchasing;
  /** Shown under its data: its bank accounts' panel. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("purchasing.suppliers.detail");
  const ts = useTranslations("purchasing.suppliers");
  const tc = useTranslations("purchasing.suppliers.contracts");
  const td = useTranslations("purchasing.suppliers.documentation");
  const { supplier, profile, contracts, documentation, invoices, payments, canManage, today } = purchasing;
  const [view, setView] = useUrlState(parseView, viewParams);
  const shown = useFilteredDocumentation(documentation, view);
  const documentsHref = companyTabHref(supplier.id, "documentos");

  // The lines folded open, kept in the page's order.
  const order = contracts.flatMap((obra) => obra.lines.map((line) => line.lineageId));
  const toggle = (lineageId: string) => setView({ ...view, open: toggleOpen(view.open, lineageId, order, []) ?? [] });

  const sectionCard = cn(cardVariants(), "scroll-mt-4");
  return (
    <div className="flex flex-col gap-[18px]">
      <SupplierHeading
        supplier={supplier}
        back={<BackLink href={SUPPLIERS_HREF} />}
        fichaHref={companyHref(supplier.id)}
        editHref={canManage ? editCompanyHref(supplier.id) : null}
        documentsHref={canManage && documentation ? documentsHref : null}
      />
      <SectionNav
        sections={[
          { id: "summary" },
          { id: "contracts", count: order.length },
          ...(documentation ? [{ id: "documentation" as const, count: documentation.documents.length + documentation.workers.length }] : []),
          { id: "invoices", count: invoices.length },
        ]}
      />

      <section id="summary" aria-label={t("nav.summary")} className="flex scroll-mt-4 flex-col gap-[18px]">
        <SupplierFigures supplier={supplier} deviation={purchasing.deviation} />
        <SupplierProfileCard supplier={supplier} profile={profile} />
        {children}
      </section>

      <section id="contracts" className={sectionCard} aria-labelledby="supplier-contracts-title">
        <h2 id="supplier-contracts-title">{tc("title")}</h2>
        <p className="m-0 max-w-[860px] text-sm text-muted-foreground">{tc("intro")}</p>
        <SupplierContracts contracts={contracts} open={view.open} onToggle={toggle} />
      </section>

      {documentation && shown && (
        <section id="documentation" className={sectionCard} aria-labelledby="supplier-documentation-title">
          <h2 id="supplier-documentation-title">{td("title")}</h2>
          <p className="m-0 max-w-[860px] text-sm text-muted-foreground">{td("intro")}</p>
          <SupplierDocumentation
            documentation={documentation}
            docs={supplier.docs ?? { available: 0, pending: 0, expired: 0 }}
            documents={shown.documents}
            workers={shown.workers}
            stateCounts={shown.stateCounts}
            filter={view}
            onFilter={(filter) => setView({ ...view, ...filter })}
            subcontractorId={supplier.id}
            kind={supplier.kind}
            manageHref={canManage ? documentsHref : null}
          />
        </section>
      )}

      <section id="invoices" className="flex scroll-mt-4 flex-col gap-3" aria-labelledby="supplier-invoices-title">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="supplier-invoices-title">
            {t("invoicesTitle")} <span className="num text-[16px] text-muted-foreground">{invoices.length}</span>
          </h2>
          <Link href={`${COMPANY_PURCHASES_HREF}?proveedor=${encodeURIComponent(supplier.id)}`} className="text-sm font-medium">
            {t("allOrders")}
          </Link>
        </div>
        <p className="m-0 text-sm text-muted-foreground">{t("invoicesHint")}</p>
        <div className={cn(cardVariants({ size: "flush" }), "pt-1.5 pb-1.5")}>
          <InvoiceTable invoices={invoices} today={today} empty={t("noInvoices")} />
        </div>
        <PaymentTable payments={payments} title={t("payments")} empty={t("noPayments")} pending={false} />
      </section>
      <p className="max-w-[860px] text-meta leading-normal text-muted-foreground">{ts("footnote")}</p>
    </div>
  );
}
