"use client";

// Container for Compras' one list (CV-02): every purchase, each at its stage
// (requested · offer received · order pending · ordered · cancelled), every
// obra's in the rail's Compras or one obra's in its Compras tab (`project`).
// The list is paged and filtered on the server: the filters live in the URL
// (./list-query), and changing one loads its first page. The CSV export asks
// the server for every row the filters keep. A request for an offer begins
// here when the page lets it (`canQuote`: the rail's list, never an obra's
// tab); a row with offers waiting leads the técnico to where they are
// approved. The views take props only.

import Link from "next/link";
import { useTransition, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Download, Plus } from "lucide-react";
import {
  orderLabel,
  PURCHASE_FLOW_STAGES,
  type PurchaseFlow,
  type PurchaseFlowRow,
} from "@repo/core/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { Pager } from "@/components/ui/pager";
import { cn } from "@/lib/utils";
import { exportPurchaseFlow } from "../../actions/purchase-flow";
import PageHeader from "../components/PageHeader";
import { useListQuery, useSearchText } from "../components/useListQuery";
import { CheckFilter, FilterBar, FilterSelect, SearchFilter } from "../components/filters";
import FlowList from "../projects/[id]/components/purchasing/FlowViews";
import { newQuoteHref } from "../projects/[id]/components/purchasing/links";
import { toCsv } from "../projects/[id]/components/purchasing/orders";
import { flowFilters, hasFlowFilter, STAGE_PARAMS, type FlowQuery } from "./list-query";

/** Saves `text` as a file in the browser. */
function download(name: string, text: string) {
  // A BOM so Excel reads the accents right.
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Later: some browsers read the URL after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ComprasScreen({
  flow,
  query,
  project = null,
  canQuote,
  canApprove,
}: {
  /** The page of purchases the URL asks for. */
  flow: PurchaseFlow;
  /** The filters as the URL has them (on a project, `projectId` is the project's). */
  query: FlowQuery;
  /**
   * One obra's list (its Compras tab): no obra filter or column, no export; `figures` is
   * what the tab shows above the list (the obra's purchasing figures).
   */
  project?: { figures: ReactNode } | null;
  /** Whether a request for an offer starts here: Administración and admins, on the rail's list. */
  canQuote: boolean;
  /** Admins and managers approve an offer. */
  canApprove: boolean;
}) {
  const t = useTranslations("purchasing.flow");
  const ts = useTranslations("purchasing.flow.stages");
  const tk = useTranslations("purchasing.kind");
  const tst = useTranslations("purchasing.status");
  const list = useListQuery();
  const [text, setText] = useSearchText(query.query, (q) => list.set({ q }));
  const [exporting, startExport] = useTransition();
  const { rows, paging, stageCounts, today } = flow;
  const empty = hasFlowFilter(query, project !== null) ? t("noMatch") : t("none");

  function exportCsv() {
    startExport(async () => {
      // Every row the filters keep, not just this page.
      const all = await exportPurchaseFlow(flowFilters(query));
      const csv = toCsv(t.raw("csv") as string[], all, (r: PurchaseFlowRow) => [
        r.projectRef,
        ts(r.stage),
        r.orderStatus ? tst(r.orderStatus) : "",
        r.orderNumber !== null ? orderLabel(r.orderNumber) : "",
        r.offerCode ?? "",
        r.subject,
        tk(r.kind),
        r.supplierName,
        r.amountCents === null ? "" : (r.amountCents / 100).toFixed(2).replace(".", ","),
        r.requestedOn ?? "",
        r.stageOn,
        r.lateDays ?? "",
      ]);
      download(t("csvName", { date: today }), csv);
    });
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <PageHeader
        title={project ? t("projectTitle") : t("title")}
        description={project ? t("projectDescription") : t("description")}
        actions={
          (canQuote || !project) && (
            <>
              {!project && (
                <Button type="button" variant="outline" className="max-sm:w-full" onClick={exportCsv} disabled={paging.total === 0 || exporting}>
                  <Download aria-hidden />
                  {t("export")}
                </Button>
              )}
              {canQuote && (
                // On the obra the list is narrowed to, if any.
                <Link href={newQuoteHref(query.projectId || undefined)} className={cn(buttonVariants(), "max-sm:-order-1 max-sm:w-full")}>
                  <Plus aria-hidden />
                  {t("newQuote")}
                </Link>
              )}
            </>
          )
        }
      />

      {project?.figures}

      <section
        className={cn(cardVariants({ size: "flush" }), "pb-1.5", list.pending && "opacity-70")}
        aria-label={t("table")}
        aria-busy={list.pending}
      >
        <FilterBar>
          <SearchFilter label={t("search")} value={text} onChange={setText} />
          <FilterSelect
            id="flow-stage"
            label={ts("label")}
            value={query.stage}
            onChange={(stage) => list.set({ etapa: stage === "all" ? null : STAGE_PARAMS[stage] })}
            options={(["all", ...PURCHASE_FLOW_STAGES] as const).map((key) => ({ value: key, label: ts(key), count: stageCounts[key] }))}
          />
          {!project && (
            <FilterSelect
              id="flow-project"
              label={t("project")}
              value={query.projectId}
              onChange={(obra) => list.set({ obra })}
              options={[{ value: "", label: t("allProjects") }, ...flow.projects.map((p) => ({ value: p.id, label: `${p.ref} ${p.address}` }))]}
            />
          )}
          <FilterSelect
            id="flow-supplier"
            label={t("supplier")}
            value={query.supplierId}
            onChange={(proveedor) => list.set({ proveedor })}
            options={[{ value: "", label: t("all") }, ...flow.suppliers.map((s) => ({ value: s.id, label: s.name }))]}
          />
          <FilterSelect
            id="flow-kind"
            label={t("kind")}
            value={query.kind}
            onChange={(kind) => list.set({ tipo: kind === "all" ? null : kind })}
            options={[
              { value: "all", label: t("all") },
              { value: "material", label: tk("material") },
              { value: "subcontract", label: tk("subcontract") },
            ]}
          />
          <CheckFilter id="flow-late" label={t("lateOnly")} checked={query.lateOnly} onChange={(late) => list.set({ retraso: late ? "1" : null })} />
        </FilterBar>

        <FlowList rows={rows} showProject={!project} canApprove={canApprove} empty={empty} />
        <Pager paging={paging} hrefOf={list.pageHref} />
      </section>
      <p className="max-w-[860px] text-meta text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
