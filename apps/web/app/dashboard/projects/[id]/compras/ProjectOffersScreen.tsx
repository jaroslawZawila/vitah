"use client";

// Container for the project's Compras › Ofertas: the offers received for the obra, under each chapter they cover,
// for the técnico (admins, managers) to approve the one to contract. Approving makes its order for Administración
// («Pedido en tramitación»); it never rejects the others. The views take props only.

import { useTranslations } from "next-intl";
import type { SupplierOffer } from "@repo/core/contract";
import { Button } from "@/components/ui/button";
import { approveOfferAction } from "../../../../actions/supplier-quotes";
import { useConfirm } from "../../../components/useConfirm";
import PageHeader from "../../../components/PageHeader";
import BackLink from "../../../components/BackLink";
import { STAGE_PARAMS } from "../../../compras/list-query";
import { purchasesHref } from "../components/purchasing/links";
import { OfferCard } from "../components/purchasing/QuoteViews";

export default function ProjectOffersScreen({
  projectId,
  offers,
  canApprove,
}: {
  projectId: string;
  offers: SupplierOffer[];
  canApprove: boolean;
}) {
  const t = useTranslations("purchasing.quotes.project");
  const tc = useTranslations("purchasing.quotes.confirm");
  const { ask, dialog } = useConfirm("purchasing.errors");
  // Under each chapter it covers, in chapter order: an offer on two chapters shows under both.
  const chapters = [...new Set(offers.flatMap((o) => o.lines.map((l) => l.chapterCode)))].sort();
  const approvedChapter = (code: string) =>
    offers.some((o) => o.status === "approved" && o.lines.some((l) => l.chapterCode === code));

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        back={<BackLink href={`${purchasesHref(projectId)}?etapa=${STAGE_PARAMS.offer_received}`} />}
        title={t("title")}
        description={t("description")}
      />
      {offers.length === 0 && <p className="text-sm text-muted-foreground">{t("none")}</p>}
      {chapters.map((code) => (
        <section key={code} className="flex flex-col gap-3">
          <h2 className="flex flex-wrap items-baseline gap-2">
            {t("chapter", { code })}
            {approvedChapter(code) && (
              <span className="text-sm font-normal text-muted-foreground">{t("chapterApproved")}</span>
            )}
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {offers
              .filter((o) => o.lines.some((l) => l.chapterCode === code))
              .map((offer) => (
                <OfferCard
                  key={offer.id}
                  offer={offer}
                  showSubject
                  actions={
                    canApprove && offer.status === "received" ? (
                      <Button
                        className="w-full sm:w-auto"
                        onClick={() =>
                          ask({
                            key: "approve",
                            t: tc,
                            values: {
                              code: offer.code,
                              supplier: offer.supplierName,
                            },
                            action: () => approveOfferAction(offer.id),
                          })
                        }
                      >
                        {t("approve")}
                      </Button>
                    ) : undefined
                  }
                />
              ))}
          </div>
        </section>
      ))}
      <p className="max-w-[860px] text-meta text-muted-foreground">{t("footnote")}</p>
      {dialog}
    </div>
  );
}
