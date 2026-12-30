"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Download, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import PageHeader from "../../../components/PageHeader";
import { NEW_COMPANY_HREF } from "../display";

/** Presentational: the Empresas page heading and its actions. */
export default function CompaniesHeader({ dossierHref, canManage }: { dossierHref: string; canManage: boolean }) {
  const t = useTranslations("subcontractors.companies");
  return (
    <PageHeader
      title={t("title")}
      description={t("intro")}
      actions={
        canManage && (
          <>
            <a className={buttonVariants({ variant: "outline" })} href={dossierHref} download>
              <Download aria-hidden />
              {t("exportDossier")}
            </a>
            <Link className={buttonVariants()} href={NEW_COMPANY_HREF}>
              <Plus aria-hidden />
              {t("register")}
            </Link>
          </>
        )
      }
    />
  );
}
