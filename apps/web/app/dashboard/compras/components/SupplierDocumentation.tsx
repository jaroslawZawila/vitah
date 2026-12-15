"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  DOC_AVAILABILITY,
  requirement,
  type DocAvailability,
  type SubcontractorKind,
  type SupplierDocCounts,
  type SupplierDocRow,
  type SupplierDocumentation as Documentation,
  type SupplierWorkerRow,
} from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { FilterSelect } from "../../projects/[id]/components/construction/Filters";
import Segmented from "../../projects/[id]/components/construction/Segmented";
import { Dash } from "../../projects/[id]/components/construction/SummaryTable";
import { usePurchaseFormat } from "../../projects/[id]/components/purchasing/format";
import { SearchFilter } from "../../projects/[id]/components/purchasing/Filters";
import { useAccessReason, useRequirementName, versionUrl, workerHref } from "../../subcontratas/components/display";
import { phoneFigures, phoneLabel } from "../../components/phone-table";
import { touchLink } from "../../components/touch";
import { AvailabilityPill } from "./SupplierDetailViews";
import { AVAILABILITY_TONE } from "./SupplierPurchasingViews";

// Presentational: a supplier's CAE documentation, one library linked to its
// obras, and its workers. The container filters (by obra, state and text, kept
// in the URL) and passes what is shown.

/** The documentation's filters: an obra (null: all), a state (null: all) and a text. */
export type DocFilter = { obra: string | null; state: DocAvailability | null; q: string };

const NO_DOC_FILTER: DocFilter = { obra: null, state: null, q: "" };

function DocumentTable({
  documents,
  obras,
  subcontractorId,
  kind,
  manageHref,
}: {
  documents: SupplierDocRow[];
  obras: number;
  subcontractorId: string;
  kind: SubcontractorKind;
  manageHref: string | null;
}) {
  const t = useTranslations("purchasing.suppliers.documentation");
  const f = usePurchaseFormat();
  const name = useRequirementName();
  const expiry = (row: SupplierDocRow) => {
    if (row.expiresAt) return f.date(row.expiresAt);
    if (row.versionId && requirement(row.requirementId)?.validityMonths === null) return t("noExpiry");
    return <Dash />;
  };
  return (
    <Table className={cn("min-w-[760px] max-md:min-w-0", phoneFigures.block)} aria-label={t("company")}>
      <TableHeader className="max-md:hidden">
        <TableRow>
          <TableHead className="pl-[18px]">{t("document")}</TableHead>
          <TableHead>{t("expires")}</TableHead>
          <TableHead>{t("state")}</TableHead>
          <TableHead>{t("obras")}</TableHead>
          <TableHead className="pr-[18px]">{t("file")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={phoneFigures.block}>
        {documents.map((row) => (
          <TableRow key={`${row.requirementId}:${row.projectId ?? ""}`} className={phoneFigures.row}>
            <TableCell className={cn("pl-[18px] whitespace-normal max-md:col-span-2", phoneFigures.cell)}>
              <span className="font-medium">{name(row.requirementId, kind)}</span>
              {row.projectId && (
                <Badge variant="outline" className="ml-1.5 max-md:ml-0">
                  {t("onlyObra")}
                </Badge>
              )}
            </TableCell>
            <TableCell className={cn("num", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("expires")}</span>
              {expiry(row)}
            </TableCell>
            <TableCell className={phoneFigures.cell}>
              <span className={phoneLabel}>{t("state")}</span>
              <AvailabilityPill availability={row.availability} />
            </TableCell>
            <TableCell className={phoneFigures.cell}>
              <span className={phoneLabel}>{t("obras")}</span>
              {row.projectRef ? (
                <span className="num">{row.projectRef}</span>
              ) : obras ? (
                t("allObrasCount", { count: obras })
              ) : (
                <span className="text-muted-foreground">{t("noObras")}</span>
              )}
            </TableCell>
            <TableCell className={cn("pr-[18px]", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("file")}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {row.versionId && (
                  <a href={versionUrl(subcontractorId, row.versionId)} target="_blank" rel="noreferrer" className={touchLink}>
                    {t("view")}
                  </a>
                )}
                {row.versions > 1 && <span className="text-meta text-muted-foreground">{t("versions", { count: row.versions })}</span>}
                {manageHref && (
                  <Link href={manageHref} className={touchLink}>
                    {t("manage")}
                  </Link>
                )}
                {!row.versionId && !manageHref && <Dash />}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function WorkerTable({ workers, kind }: { workers: SupplierWorkerRow[]; kind: SubcontractorKind }) {
  const t = useTranslations("purchasing.suppliers.documentation");
  const categories = useTranslations("subcontractors.categories");
  const reason = useAccessReason();
  return (
    <Table className={cn("min-w-[760px] max-md:min-w-0", phoneFigures.block)} aria-label={t("workers")}>
      <TableHeader className="max-md:hidden">
        <TableRow>
          <TableHead className="pl-[18px]">{t("worker")}</TableHead>
          <TableHead>{t("idDocument")}</TableHead>
          <TableHead>{t("workerDocs")}</TableHead>
          <TableHead className="pr-[18px]">{t("state")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className={phoneFigures.block}>
        {workers.map((worker) => (
          <TableRow key={worker.id} className={phoneFigures.row}>
            <TableCell className={cn("pl-[18px] whitespace-normal max-md:col-span-2", phoneFigures.cell)}>
              <Link href={workerHref(worker.id)} className={cn("font-medium text-brand-ink hover:text-primary", touchLink)}>
                {worker.name}
              </Link>
              {worker.category && <span className="block text-meta text-muted-foreground">{categories(worker.category)}</span>}
            </TableCell>
            <TableCell className={cn("num", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("idDocument")}</span>
              {worker.idDocumentMasked}
            </TableCell>
            <TableCell className={cn("whitespace-normal max-md:col-span-2", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("workerDocs")}</span>
              <span>
                {t("docsAvailable", { count: worker.docsAvailable })}
                {worker.reasons.length > 0 && (
                  <span className="block text-meta text-muted-foreground">
                    {worker.reasons.map((r) => reason(r, kind)).join(" · ")}
                  </span>
                )}
              </span>
            </TableCell>
            <TableCell className={cn("pr-[18px]", phoneFigures.cell)}>
              <span className={phoneLabel}>{t("state")}</span>
              <AvailabilityPill availability={worker.availability} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function SupplierDocumentation({
  documentation,
  docs,
  documents,
  workers,
  stateCounts,
  filter,
  onFilter,
  subcontractorId,
  kind,
  manageHref,
}: {
  documentation: Documentation;
  /** Its documents by availability, all of them (the supplier's `docs`). */
  docs: SupplierDocCounts;
  /** What the filters leave. */
  documents: SupplierDocRow[];
  workers: SupplierWorkerRow[];
  /** Each state's count under the other filters, and all of them. */
  stateCounts: Record<DocAvailability | "all", number>;
  filter: DocFilter;
  onFilter: (filter: DocFilter) => void;
  subcontractorId: string;
  kind: SubcontractorKind;
  /** Where its documents are uploaded and validated (the Subcontratas ficha); null for who can't. */
  manageHref: string | null;
}) {
  const t = useTranslations("purchasing.suppliers.documentation");
  const tc = useTranslations("purchasing.suppliers.docs");
  const total = documentation.documents.length + documentation.workers.length;
  const filtered = filter.obra !== null || filter.state !== null || filter.q.trim() !== "";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" aria-label={t("company")}>
        {DOC_AVAILABILITY.filter((key) => key === "available" || docs[key] > 0).map((key) => (
          <Badge key={key} variant={AVAILABILITY_TONE[key]}>
            {tc(`${key}Count`, { count: docs[key] })}
          </Badge>
        ))}
      </div>

      <div role="search" aria-label={t("filters")} className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        {documentation.obras.length > 0 && (
          <FilterSelect
            id="supplier-docs-obra"
            label={t("obra")}
            value={filter.obra ?? ""}
            onChange={(value) => onFilter({ ...filter, obra: value || null })}
            options={[
              { value: "", label: t("allObras") },
              ...documentation.obras.map((obra) => ({ value: obra.projectId, label: `${obra.projectRef} · ${obra.projectAddress}` })),
            ]}
          />
        )}
        <Segmented
          label={t("states.label")}
          value={filter.state ?? "all"}
          onChange={(key) => onFilter({ ...filter, state: key === "all" ? null : key })}
          options={(["all", ...DOC_AVAILABILITY] as const).map((key) => ({
            key,
            label: t(`states.${key}`),
            count: stateCounts[key],
          }))}
        />
        <SearchFilter label={t("search")} value={filter.q} onChange={(q) => onFilter({ ...filter, q })} className="max-w-[280px]" />
        <span className="text-meta text-muted-foreground" aria-live="polite">
          {t("shown", { shown: documents.length + workers.length, total })}
        </span>
        {filtered && (
          <Button type="button" variant="ghost" onClick={() => onFilter(NO_DOC_FILTER)}>
            {t("clear")}
          </Button>
        )}
      </div>

      <section aria-labelledby="supplier-docs-company" className="-mx-[18px] flex flex-col gap-1.5">
        <h3 id="supplier-docs-company" className="m-0 px-[18px] font-sans text-sm font-semibold">
          {t("company")} <span className="num text-muted-foreground">{documents.length}</span>
        </h3>
        {documents.length ? (
          <DocumentTable
            documents={documents}
            obras={documentation.obras.length}
            subcontractorId={subcontractorId}
            kind={kind}
            manageHref={manageHref}
          />
        ) : (
          <p className="m-0 px-[18px] py-3 text-sm text-muted-foreground">{t("noCompany")}</p>
        )}
      </section>

      <section aria-labelledby="supplier-docs-workers" className="-mx-[18px] flex flex-col gap-1.5">
        <h3 id="supplier-docs-workers" className="m-0 px-[18px] font-sans text-sm font-semibold">
          {t("workers")} <span className="num text-muted-foreground">{workers.length}</span>
        </h3>
        {workers.length ? (
          <WorkerTable workers={workers} kind={kind} />
        ) : (
          <p className="m-0 px-[18px] py-3 text-sm text-muted-foreground">{t("noWorkers")}</p>
        )}
      </section>
      <p className="m-0 text-meta leading-normal text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
