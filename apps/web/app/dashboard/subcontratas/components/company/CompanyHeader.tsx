"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Download, Pencil } from "lucide-react";
import { companyType, type SubcontractorDetail } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import BackLink from "../../../components/BackLink";
import PageHeader from "../../../components/PageHeader";
import { CompanyStatusBadge } from "../Badges";
import { dossierUrl, editCompanyHref } from "../display";

/** Presentational: the company's name, status and identity, with its actions (its tabs come next). */
export default function CompanyHeader({ company }: { company: SubcontractorDetail }) {
  const t = useTranslations("subcontractors.company");
  const ts = useTranslations("subcontractors");
  const meta: [string, React.ReactNode][] = [
    [company.kind === "company" ? t("meta.taxId") : t("meta.nif"), <span key="tax" className="num">{company.taxId}</span>],
    [t("meta.trades"), company.trades.map((trade) => ts(`trades.${trade}`)).join(" · ") || "—"],
    [
      t("meta.rea"),
      <span key="rea">
        {company.reaNumber && <span className="num">{company.reaNumber} · </span>}
        {ts(`regions.${company.reaRegion}`)}
      </span>,
    ],
  ];

  return (
    <PageHeader
      tabsFollow
      back={<BackLink href="/dashboard/subcontratas/empresas" />}
      eyebrow={ts(`fields.types.${companyType(company)}.label`)}
      title={company.legalName}
      status={company.suppliesOnly ? <Badge variant="outline">{ts("noCae")}</Badge> : <CompanyStatusBadge status={company.status.status} />}
      description={
        <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1">
          {meta.map(([label, value]) => (
            <div key={label} className="flex gap-1.5">
              <dt>{label}</dt>
              <dd className="m-0 text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      }
      actions={
        company.canManage && (
          <>
            {/* The dossier holds CIFs and DNIs in full: admins and managers only. */}
            {!company.suppliesOnly && (
              <a className={buttonVariants({ variant: "outline" })} href={dossierUrl({ subcontractorId: company.id })} download>
                <Download aria-hidden />
                {t("dossier")}
              </a>
            )}
            <Link className={buttonVariants({ variant: "outline" })} href={editCompanyHref(company.id)}>
              <Pencil aria-hidden />
              {t("edit")}
            </Link>
          </>
        )
      }
    />
  );
}
