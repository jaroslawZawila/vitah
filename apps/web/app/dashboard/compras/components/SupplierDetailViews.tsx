"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Pencil, Upload } from "lucide-react";
import type { DocAvailability, PurchaseSupplierItem, SupplierProfile, SupplierPurchasing } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { deviationTone } from "../../projects/[id]/components/construction/format";
import { Dot } from "../../projects/[id]/components/construction/pills";
import Kpi from "../../projects/[id]/components/obra/Kpi";
import { day, usePurchaseFormat } from "../../projects/[id]/components/purchasing/format";
import { touchLink } from "../../components/touch";
import { useVatLabel } from "../../components/vat-basis";
import { AVAILABILITY_TONE, DocsPill, useSupplierType } from "./SupplierPurchasingViews";

// Presentational: a supplier's page in Compras, its heading, summary and data.
// The container (proveedores/[id]/SupplierScreen) holds the view's state.

/** A document's or worker's availability: Disponible, Pendiente, Caducado. */
export function AvailabilityPill({ availability }: { availability: DocAvailability }) {
  const t = useTranslations("purchasing.suppliers.docs");
  return (
    <Badge variant={AVAILABILITY_TONE[availability]}>
      <Dot />
      {t(availability)}
    </Badge>
  );
}

/** The supplier's name, code, type and documents, with where its data and documents are changed. */
export function SupplierHeading({
  supplier,
  fichaHref,
  editHref,
  documentsHref,
}: {
  supplier: PurchaseSupplierItem;
  fichaHref: string;
  /** Null when the user can't change them; `documentsHref` also for a supplier without CAE. */
  editHref: string | null;
  documentsHref: string | null;
}) {
  const t = useTranslations("purchasing.suppliers.detail");
  const typeOf = useSupplierType();
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        <span className="eyebrow">{t("eyebrow")}</span>
        <h1 className="mt-1.5 [overflow-wrap:anywhere]">{supplier.legalName}</h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-muted-foreground">
          {supplier.supplierCode && (
            <Badge variant="outline" className="num">
              {supplier.supplierCode}
            </Badge>
          )}
          <span>{typeOf(supplier)}</span>
          <DocsPill docs={supplier.docs} full />
          <Link href={fichaHref} className={cn("font-medium text-brand-ink hover:text-primary", touchLink)}>
            {t("ficha")}
          </Link>
        </div>
      </div>
      {(editHref || documentsHref) && (
        <div className="flex flex-wrap gap-2">
          {editHref && (
            <Link href={editHref} className={buttonVariants({ variant: "outline" })}>
              <Pencil aria-hidden />
              {t("editData")}
            </Link>
          )}
          {documentsHref && (
            <Link href={documentsHref} className={buttonVariants()}>
              <Upload aria-hidden />
              {t("uploadDocument")}
            </Link>
          )}
        </div>
      )}
    </header>
  );
}

type SupplierSection = "summary" | "contracts" | "documentation" | "invoices";

/** The page's sections, each a jump to its heading (`id`), with how many it holds. */
export function SectionNav({ sections }: { sections: { id: SupplierSection; count?: number }[] }) {
  const t = useTranslations("purchasing.suppliers.detail.nav");
  return (
    <nav aria-label={t("label")}>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {sections.map(({ id, count }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border bg-card px-3.5 text-sm font-medium text-foreground hover:border-primary hover:text-primary pointer-coarse:min-h-11"
            >
              {t(id)}
              {count !== undefined && <span className="num text-muted-foreground">{count}</span>}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Four figures: contracted, the deviation of the closed lines it contracts alone, invoiced (and paid), all without
 * VAT; what is owed (and past due, and retained), with VAT.
 */
export function SupplierFigures({
  supplier,
  deviation,
}: {
  supplier: PurchaseSupplierItem;
  deviation: SupplierPurchasing["deviation"];
}) {
  const t = useTranslations("purchasing.suppliers.figures");
  const f = usePurchaseFormat();
  const vat = useVatLabel();
  const overdue = supplier.overdueCents > 0;
  const cents = deviation.deviationCents;
  return (
    <section aria-label={t("label")} className="grid grid-cols-1 gap-3.5 min-[480px]:grid-cols-2 xl:grid-cols-4">
      <Kpi
        label={t("contracted")}
        value={f.money(supplier.contractedCents)}
        hints={[t("contractedHint", { orders: supplier.orders, projects: supplier.projects })]}
      />
      <Kpi
        label={t("deviation")}
        value={<span className={deviationTone(cents)}>{cents === null ? "—" : f.signedMoney(cents)}</span>}
        hints={[`${t("deviationHint", { count: deviation.closedLines })}${cents ? ` · ${cents > 0 ? t("overrun") : t("saving")}` : ""}`]}
      />
      <Kpi
        label={t("invoiced")}
        value={f.money(supplier.invoicedCents)}
        hints={[t("paidHint", { amount: f.money(supplier.paidCents) })]}
      />
      <Kpi
        label={vat(t("outstanding"))}
        value={<span className={cn(overdue && "text-bad")}>{f.money(supplier.outstandingCents)}</span>}
        className={cn(overdue && "border-bad/40")}
        hints={[
          overdue ? t("overdue", { amount: f.money(supplier.overdueCents) }) : t("nothingOverdue"),
          ...(supplier.retainedCents ? [t("retainedHint", { amount: f.money(supplier.retainedCents) })] : []),
        ]}
      />
    </section>
  );
}

function Item({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", wide && "sm:col-span-2")}>
      <dt className="eyebrow">{label}</dt>
      <dd className="m-0 text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** The supplier's data as its Subcontratas ficha holds it and the terms its orders were placed on. */
export function SupplierProfileCard({ supplier, profile }: { supplier: PurchaseSupplierItem; profile: SupplierProfile }) {
  const t = useTranslations("purchasing.suppliers.profile");
  const trades = useTranslations("subcontractors.trades");
  const vatKinds = useTranslations("purchasing.vat");
  const f = usePurchaseFormat();
  const typeOf = useSupplierType();
  const { terms } = profile;
  const contact = profile.siteContact ?? profile.legalRep;
  const place = [profile.postalCode, profile.city].filter(Boolean).join(" ");
  const address = [profile.address, place && profile.province && profile.province !== profile.city ? `${place} (${profile.province})` : place]
    .filter(Boolean)
    .join(" · ");
  const none = <span className="text-muted-foreground">—</span>;
  const noTerms = <span className="text-muted-foreground">{t("noTerms")}</span>;
  return (
    <section className={cardVariants()} aria-labelledby="supplier-profile-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="supplier-profile-title">{t("title")}</h2>
        <span className="text-meta text-muted-foreground">{t("registered", { date: f.date(day(profile.createdAt)) })}</span>
      </div>
      <dl className="m-0 grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        <Item label={t("legalName")}>{supplier.legalName}</Item>
        <Item label={t("taxId")}>
          <span className="num">{supplier.taxId}</span>
        </Item>
        <Item label={t("type")}>{typeOf(supplier)}</Item>
        {profile.trades.length > 0 && <Item label={t("trades")}>{profile.trades.map((trade) => trades(trade)).join(", ")}</Item>}
        <Item label={t("address")} wide>
          {address || none}
        </Item>
        <Item label={t("contact")}>
          {contact ?? none}
          {profile.siteContact && profile.siteContactPhone && (
            <span className="block text-meta text-muted-foreground">{profile.siteContactPhone}</span>
          )}
        </Item>
        <Item label={t("phone")}>
          {profile.phone ? (
            <a href={`tel:${profile.phone.replace(/\s/g, "")}`} className={touchLink}>
              {profile.phone}
            </a>
          ) : (
            none
          )}
        </Item>
        <Item label={t("email")}>
          {profile.email ? (
            <a href={`mailto:${profile.email}`} className={touchLink}>
              {profile.email}
            </a>
          ) : (
            none
          )}
        </Item>
        <Item label={t("paymentTerms")}>
          {terms.paymentDays.length ? terms.paymentDays.map((days) => t("paymentDays", { days })).join(" / ") : noTerms}
        </Item>
        <Item label={t("vat")}>{terms.vatKinds.length ? terms.vatKinds.map((kind) => vatKinds(kind)).join(" / ") : noTerms}</Item>
        <Item label={t("retention")}>
          {terms.retentionBp.length ? terms.retentionBp.map((bp) => (bp ? f.share(bp) : t("noRetention"))).join(" / ") : noTerms}
        </Item>
      </dl>
    </section>
  );
}
