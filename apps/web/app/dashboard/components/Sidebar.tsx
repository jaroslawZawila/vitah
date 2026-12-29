"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useParams, usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArchiveRestore, Building2, FolderKanban, HardHat, KeyRound, Landmark, LogOut, Receipt, Settings, ShieldCheck, ShoppingCart, UserCog, type LucideIcon } from "lucide-react";
import { APP_LANGUAGES, type AppLanguage, type MfaStatus, type PurchasingCounts, type SalesCounts, type SubcontractorCounts } from "@repo/core/contract";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import ChangePasswordDialog from "./ChangePasswordDialog";
import type { PasswordChangeResult } from "./ChangePasswordForm";
import { PROJECT_TABS } from "./place";
import TwoStepDialog, { type TwoStepActions } from "./TwoStepDialog";
import { useActiveInView } from "./useActiveInView";
import ProjectsBackLink from "../projects/components/ProjectsBackLink";
import {
  COMPANY_PURCHASES_HREF,
  INVOICES_HREF,
  MANAGEMENT_HREF,
  PAYMENTS_HREF,
  REMITTANCES_LIST_HREF,
  SUPPLIERS_HREF,
} from "../projects/[id]/components/purchasing/links";

// The rail's sections, in its order: Proyectos · Compras · Ventas · Gerencia · Usuarios, then the "Red" group
// (Subcontratas). Compras, Ventas and Gerencia list their pages under them (PagedSection).
type NavItem = { key: "projects" | "users"; href: string; icon: LucideIcon };
const PROJECTS: NavItem = { key: "projects", href: "/dashboard/projects", icon: FolderKanban };
const SALES_HREF = "/dashboard/ventas";
/** Admins only. */
const ADMIN_ITEMS: NavItem[] = [{ key: "users", href: "/dashboard/users", icon: UserCog }];

const SUBCONTRACTORS_HREF = "/dashboard/subcontratas";

/** What users deleted, for an admin to restore: reached from the settings menu, not a rail section. */
const DELETED_HREF = "/dashboard/eliminados";

/** The office the client's app shows on Contacto, for an admin to set: also in the settings menu. */
const OFFICE_CONTACT_HREF = "/dashboard/contacto";

/** The Subcontratas section's pages, nested under it in the rail's "Red" group. */
const SUBCONTRACTOR_TABS = [
  { key: "companies", href: `${SUBCONTRACTORS_HREF}/empresas` },
  { key: "workers", href: `${SUBCONTRACTORS_HREF}/trabajadores` },
  { key: "expiries", href: `${SUBCONTRACTORS_HREF}/empresas#caducidades` },
] as const;

/**
 * Compras' pages, nested under it in the rail, each with the count it shows (if any). The first is its one list
 * (CV-02): every purchase at its stage, from the request for an offer to the order.
 */
const PURCHASE_TABS = [
  { key: "flow", href: COMPANY_PURCHASES_HREF },
  { key: "invoices", href: INVOICES_HREF, count: "invoices" },
  { key: "suppliers", href: SUPPLIERS_HREF, count: "suppliers" },
] as const satisfies readonly PageTab[];

/** Gerencia's pages: what is paid to the suppliers and the bank remittances that pay it. */
const MANAGEMENT_TABS = [
  { key: "payments", href: PAYMENTS_HREF, count: "payments" },
  { key: "remittances", href: REMITTANCES_LIST_HREF },
] as const satisfies readonly PageTab[];

/** Ventas' pages: the hitos to invoice and collect, and the customers. */
const SALES_TABS = [
  { key: "invoices", href: `${SALES_HREF}/facturas` },
  { key: "customers", href: `${SALES_HREF}/clientes` },
] as const;

type PageTab = { key: string; href: string; count?: keyof PurchasingCounts };

const navLinkClass = (active: boolean) =>
  cn(
    "relative flex min-h-11 items-center gap-2 rounded-[9px] px-2.5 text-sm font-medium text-rail-foreground transition-colors hover:bg-white/6 max-lg:flex-none max-lg:whitespace-nowrap lg:min-h-10 lg:gap-[11px] lg:pointer-coarse:min-h-11 lg:px-3 lg:text-[14.5px]",
    active &&
      "bg-white/8 text-white lg:before:absolute lg:before:inset-y-2 lg:before:-left-3.5 lg:before:w-[3px] lg:before:rounded-r-[3px] lg:before:bg-rail-accent",
  );

/**
 * Below `lg`, a strip of the top bar that scrolls sideways (by touch or trackpad, no bar of its own).
 * scroll-ok: not positioned on purpose, so the second row under it anchors to the bar and is not clipped by the strip;
 * every badge's hidden text sits in a positioned link instead.
 */
const stripClass = "max-lg:overflow-x-auto max-lg:[scrollbar-width:none]";

/**
 * Below `lg`, the top bar's second row (a project's tabs, or Subcontratas', Compras', Ventas' or Gerencia's pages). It is
 * nested in the sections' strip (under its section, as the column shows it from `lg` up), so it is
 * placed at the foot of the bar, absolute to it and not clipped by that strip. Whatever renders one
 * marks it `data-sub-row`, and the bar then keeps room for it (`has-[[data-sub-row]]`).
 */
const subRowClass = "max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:px-2 max-lg:pb-1 sm:max-lg:px-3";

/**
 * The grafito rail. From `lg` up it is a sticky column; below, a top bar of at most two rows: the
 * brand mark, the sections scrolling sideways and the settings menu; then, inside a project, its
 * tabs (or Subcontratas', Compras', Ventas' or Gerencia's pages), also scrolling sideways. The section and the tab the
 * user is on are scrolled into view.
 */
export default function Sidebar({
  name,
  email,
  isAdmin,
  subcontractors = null,
  purchases = null,
  sales = null,
  language,
  onLanguageChange,
  onPasswordChange,
  twoStep = null,
  onSignOut,
}: {
  name: string | null;
  email: string | null;
  isAdmin: boolean;
  /** The Subcontratas badges; null hides them. */
  subcontractors?: SubcontractorCounts | null;
  /** Compras' and Gerencia's counts and Compras' badge (invoices due); null hides them. */
  purchases?: PurchasingCounts | null;
  /** Ventas' badge (hitos to invoice, corrections not seen); null hides it. */
  sales?: SalesCounts | null;
  /** The portal's language, the user's setting. */
  language: AppLanguage;
  onLanguageChange: (language: AppLanguage) => Promise<{ error?: string }>;
  /** Changes the signed-in user's own password; the form has `currentPassword` and `newPassword`. */
  onPasswordChange: (form: FormData) => Promise<PasswordChangeResult>;
  /** The signed-in user's two-step verification and what its dialog does; null hides it. */
  twoStep?: { status: MfaStatus; actions: TwoStepActions } | null;
  /** Signs this browser out, back to the login page. */
  onSignOut: () => Promise<void>;
}) {
  const pathname = usePathname();
  // Only set on `projects/[id]` routes, so not on e.g. `projects/new`.
  const { id: projectId } = useParams<{ id?: string }>();
  // One dialog for both settings menus (the rail's foot and the top bar's corner).
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [twoStepOpen, setTwoStepOpen] = useState(false);
  const onTwoStep = twoStep ? () => setTwoStepOpen(true) : undefined;
  const sections = useRef<HTMLElement>(null);
  useActiveInView(sections, pathname, "[data-active]");

  return (
    <aside
      className="relative flex flex-col gap-3 bg-rail px-4 py-3 text-rail-foreground max-lg:flex-row max-lg:items-center max-lg:gap-1 max-lg:px-2 max-lg:py-1 max-lg:has-[[data-sub-row]]:pb-[52px] sm:max-lg:px-3 lg:sticky lg:top-0 lg:h-svh lg:gap-[18px] lg:overflow-y-auto lg:px-3.5 lg:py-[22px]"
    >
      <div className="flex items-center gap-[11px] max-lg:contents lg:px-2">
        <div className="grid size-8 flex-none place-items-center rounded-full border-2 border-rail-accent font-heading text-sm font-bold text-rail-accent max-lg:mx-1 lg:size-10">
          V
        </div>
        <div className="max-lg:hidden">
          <div className="font-heading text-lg leading-none font-bold tracking-[0.16em] text-white lg:text-[21px]">
            ViTAH
          </div>
          <div className="mt-1 text-xs tracking-[0.12em] text-rail-muted uppercase">
            OS Platform
          </div>
        </div>
      </div>

      <nav ref={sections} className={cn("flex gap-0.5 max-lg:min-w-0 max-lg:flex-1 lg:flex-col", stripClass)}>
        <SectionLink item={PROJECTS} pathname={pathname}>
          {(active) => projectId && active && <ProjectTabs projectId={projectId} pathname={pathname} />}
        </SectionLink>
        <PurchasesNav pathname={pathname} counts={purchases} />
        <SalesNav pathname={pathname} counts={sales} />
        <ManagementNav pathname={pathname} counts={purchases} />
        {isAdmin && ADMIN_ITEMS.map((item) => <SectionLink key={item.key} item={item} pathname={pathname} />)}
        <SubcontractorsNav pathname={pathname} counts={subcontractors} />
      </nav>
      {/* The phone's top bar ends with the avatar; from `lg` up the menu is at the foot of the rail. */}
      <SettingsMenu
        name={name}
        email={email}
        isAdmin={isAdmin}
        language={language}
        onLanguageChange={onLanguageChange}
        onChangePassword={() => setPasswordOpen(true)}
        onTwoStep={onTwoStep}
        onSignOut={onSignOut}
        compact
        className="flex-none lg:hidden"
      />

      <div className="mt-auto hidden border-t border-white/8 pt-3 lg:block">
        <SettingsMenu
          name={name}
          email={email}
          isAdmin={isAdmin}
          language={language}
          onLanguageChange={onLanguageChange}
          onChangePassword={() => setPasswordOpen(true)}
          onTwoStep={onTwoStep}
          onSignOut={onSignOut}
          className="w-full"
        />
      </div>
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} onSubmit={onPasswordChange} />
      {twoStep && (
        <TwoStepDialog open={twoStepOpen} onOpenChange={setTwoStepOpen} status={twoStep.status} actions={twoStep.actions} />
      )}
    </aside>
  );
}

/**
 * Who is signed in, opening their settings (the portal's language, saved on their account,
 * changing their password, and signing out): at the foot of the rail on desktop, in the top bar's
 * corner below `lg` (the avatar alone, `compact`; its menu then starts with who is signed in).
 */
function SettingsMenu({
  name,
  email,
  isAdmin,
  language,
  onLanguageChange,
  onChangePassword,
  onTwoStep,
  onSignOut,
  compact = false,
  className,
}: {
  /** The avatar alone (the phone's top bar). */
  compact?: boolean;
  name: string | null;
  email: string | null;
  /** Admins also reach what users deleted, to restore it. */
  isAdmin: boolean;
  language: AppLanguage;
  onLanguageChange: (language: AppLanguage) => Promise<{ error?: string }>;
  /** Opens the change-password dialog. */
  onChangePassword: () => void;
  /** Opens the two-step verification dialog; without it the item is not offered. */
  onTwoStep?: () => void;
  onSignOut: () => Promise<void>;
  className: string;
}) {
  const t = useTranslations("sidebar");
  const [pending, startTransition] = useTransition();
  const displayName = name || email || "";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "relative flex min-h-11 min-w-0 items-center gap-2.5 rounded-[9px] px-2 text-left transition-colors hover:bg-white/6 data-popup-open:bg-white/8",
          compact && "min-w-11 justify-center",
          className,
        )}
      >
        <span className="grid size-[30px] flex-none place-items-center rounded-full bg-verde-oliva-dark text-sm font-bold text-white">
          {displayName.charAt(0).toUpperCase()}
        </span>
        {!compact && (
          <>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-white">{displayName}</span>
              {name && email && <span className="block truncate text-xs text-rail-muted">{email}</span>}
            </span>
            <Settings aria-hidden className="ml-auto size-4 flex-none text-rail-muted" strokeWidth={1.8} />
          </>
        )}
        <span className="sr-only">{t("settings")}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {compact && (
          <>
            {/* Who is signed in: the avatar alone does not say it. */}
            <div className="px-2 py-1.5">
              <div className="truncate text-sm font-semibold">{displayName}</div>
              {name && email && <div className="truncate text-meta text-muted-foreground">{email}</div>}
            </div>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("language.label")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={language}
            disabled={pending}
            onValueChange={(lang: AppLanguage) => {
              // Base UI reports a click on the current value too.
              if (lang === language) return;
              startTransition(async () => {
                await onLanguageChange(lang);
              });
            }}
          >
            {APP_LANGUAGES.map((lang) => (
              <DropdownMenuRadioItem key={lang} value={lang} lang={lang}>
                {t(`language.${lang}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onChangePassword}>
          <KeyRound aria-hidden strokeWidth={1.8} />
          {t("changePassword")}
        </DropdownMenuItem>
        {onTwoStep && (
          <DropdownMenuItem onClick={onTwoStep}>
            <ShieldCheck aria-hidden strokeWidth={1.8} />
            {t("twoStep")}
          </DropdownMenuItem>
        )}
        {isAdmin && (
          <DropdownMenuItem render={<Link href={OFFICE_CONTACT_HREF} />}>
            <Building2 aria-hidden strokeWidth={1.8} />
            {t("officeContact")}
          </DropdownMenuItem>
        )}
        {isAdmin && (
          <DropdownMenuItem render={<Link href={DELETED_HREF} />}>
            <ArchiveRestore aria-hidden strokeWidth={1.8} />
            {t("deleted")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={pending}
          onClick={() => {
            startTransition(async () => {
              await onSignOut();
            });
          }}
        >
          <LogOut aria-hidden strokeWidth={1.8} />
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SubcontractorsNav({ pathname, counts }: { pathname: string; counts: SubcontractorCounts | null }) {
  const t = useTranslations("sidebar");
  const active = pathname.startsWith(SUBCONTRACTORS_HREF);
  const expiries = counts?.expiries ?? 0;

  return (
    <div className="max-lg:contents">
      <p className="hidden px-3 pt-3 pb-1 text-xs font-semibold tracking-[0.12em] text-rail-muted uppercase lg:block">
        {t("network")}
      </p>
      <SectionHead href={`${SUBCONTRACTORS_HREF}/empresas`} icon={HardHat} label={t("subcontractors")} active={active} expands>
        {!active && expiries > 0 && (
          <span className="ml-auto rounded-full bg-bad px-1.5 font-mono text-xs text-destructive-foreground">
            {expiries}
            <span className="sr-only"> · {t("subcontractorTabs.expiriesCount", { count: expiries })}</span>
          </span>
        )}
      </SectionHead>
      {active && (
        <SubList label={t("subcontractorTabs.label")} pathname={pathname} subRow>
          {SUBCONTRACTOR_TABS.map((tab) => {
            const current = tab.key !== "expiries" && pathname.startsWith(tab.href);
            const count = counts?.[tab.key];
            return (
              <li key={tab.key} className="flex-none">
                <Link href={tab.href} className={cn(subLinkClass(current), "gap-2")} aria-current={current ? "page" : undefined}>
                  {t(`subcontractorTabs.${tab.key}`)}
                  {count !== undefined && (tab.key !== "expiries" || count > 0) && (
                    <span
                      className={cn(
                        "ml-auto rounded-full px-1.5 font-mono text-xs",
                        tab.key === "expiries" ? "bg-bad text-destructive-foreground" : "bg-white/9 text-rail-foreground",
                      )}
                    >
                      {count}
                      {tab.key === "expiries" && (
                        <span className="sr-only"> · {t("subcontractorTabs.expiriesCount", { count })}</span>
                      )}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </SubList>
      )}
    </div>
  );
}

/** A section's link in the rail: its icon and name, marked while the user is in it; `children` is its badge. */
function SectionHead({
  href,
  icon: Icon,
  label,
  active,
  expands = false,
  children,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  active: boolean;
  /** It lists its pages under it while active. */
  expands?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Link href={href} className={navLinkClass(active)} aria-expanded={expands ? active : undefined} data-active={active || undefined}>
      <Icon aria-hidden className={cn("size-[19px] flex-none opacity-85", active && "text-rail-accent opacity-100")} strokeWidth={1.8} />
      {label}
      {children}
    </Link>
  );
}

/** A section with no pages of its own in the rail; `children` adds what goes under it (a project's tabs). */
function SectionLink({
  item,
  pathname,
  children,
}: {
  item: NavItem;
  pathname: string;
  children?: (active: boolean) => React.ReactNode;
}) {
  const t = useTranslations("sidebar");
  const active = pathname.startsWith(item.href);
  return (
    <div className="max-lg:contents">
      <SectionHead href={item.href} icon={item.icon} label={t(item.key)} active={active} />
      {children?.(active)}
    </div>
  );
}

/** Ventas, with a badge while hitos wait to be invoiced or a correction to be seen. */
function SalesNav({ pathname, counts }: { pathname: string; counts: SalesCounts | null }) {
  const t = useTranslations("sidebar");
  const waiting = (counts?.toInvoice ?? 0) + (counts?.withdrawn ?? 0);
  return (
    <PagedSection
      href={SALES_HREF}
      icon={Receipt}
      label={t("sales")}
      listLabel={t("salesTabs.label")}
      tabs={SALES_TABS.map((tab) => ({ ...tab, label: t(`salesTabs.${tab.key}`), count: tab.key === "invoices" ? counts?.toInvoice : undefined }))}
      pathname={pathname}
      badge={
        waiting > 0 && (
          <span className="ml-auto rounded-full bg-bad px-1.5 font-mono text-xs text-destructive-foreground">
            {waiting}
            <span className="sr-only"> · {t("salesCount", { count: waiting })}</span>
          </span>
        )
      }
    />
  );
}

function PurchasesNav({ pathname, counts }: { pathname: string; counts: PurchasingCounts | null }) {
  const t = useTranslations("sidebar");
  const due = counts?.dueAttention ?? 0;
  return (
    <PagedSection
      href={COMPANY_PURCHASES_HREF}
      icon={ShoppingCart}
      label={t("purchases")}
      listLabel={t("purchaseTabs.label")}
      tabs={PURCHASE_TABS.map((tab) => ({ ...tab, label: t(`purchaseTabs.${tab.key}`), count: "count" in tab ? counts?.[tab.count] : undefined }))}
      pathname={pathname}
      badge={
        due > 0 && (
          <span className="ml-auto rounded-full bg-bad px-1.5 font-mono text-xs text-destructive-foreground">
            {due}
            <span className="sr-only"> · {t("purchaseTabs.dueCount", { count: due })}</span>
          </span>
        )
      }
    />
  );
}

function ManagementNav({ pathname, counts }: { pathname: string; counts: PurchasingCounts | null }) {
  const t = useTranslations("sidebar");
  return (
    <PagedSection
      href={MANAGEMENT_HREF}
      icon={Landmark}
      label={t("management")}
      listLabel={t("managementTabs.label")}
      tabs={MANAGEMENT_TABS.map((tab) => ({ ...tab, label: t(`managementTabs.${tab.key}`), count: "count" in tab ? counts?.[tab.count] : undefined }))}
      pathname={pathname}
    />
  );
}

/** A section that lists its pages under it while the user is in it, each with its count (if any). */
function PagedSection({
  href,
  icon,
  label,
  listLabel,
  tabs,
  pathname,
  badge,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  listLabel: string;
  tabs: { key: string; href: string; label: string; count?: number }[];
  pathname: string;
  /** Beside the section's name, whether it is open or not. */
  badge?: React.ReactNode;
}) {
  const active = pathname.startsWith(href);
  // A page at the section's own address is current there and on what belongs to no sibling (a request's pages).
  const current = (tabHref: string) =>
    tabHref === href ? active && !tabs.some((other) => other.href !== href && pathname.startsWith(other.href)) : pathname.startsWith(tabHref);

  return (
    <div className="max-lg:contents">
      <SectionHead href={href} icon={icon} label={label} active={active} expands>
        {badge}
      </SectionHead>
      {active && (
        <SubList label={listLabel} pathname={pathname} subRow>
          {tabs.map((tab) => {
            const here = current(tab.href);
            const { count } = tab;
            return (
              <li key={tab.key} className="flex-none">
                <Link href={tab.href} className={cn(subLinkClass(here), "gap-2")} aria-current={here ? "page" : undefined}>
                  {tab.label}
                  {count !== undefined && (
                    <span className="ml-auto rounded-full bg-white/9 px-1.5 font-mono text-xs text-rail-foreground">{count}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </SubList>
      )}
    </div>
  );
}

const subLinkClass = (current: boolean) =>
  cn(
    "relative flex min-h-11 items-center rounded-full px-3 text-sm whitespace-nowrap text-rail-muted transition-colors hover:text-rail-foreground lg:-ml-px lg:min-h-9 lg:rounded-none lg:pointer-coarse:min-h-11 lg:border-l-2 lg:border-transparent lg:px-3.5",
    current && "bg-white/10 font-semibold text-white lg:border-rail-accent lg:bg-transparent",
  );

/** A section's pages: nested under it in the column; the second row of the phone's top bar. */
function SubList({
  label,
  pathname,
  subRow = false,
  className,
  children,
}: {
  label: string;
  pathname: string;
  /** It is itself the second row of the phone's top bar (a project's tabs sit in a row with the way back). */
  subRow?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const strip = useRef<HTMLUListElement>(null);
  useActiveInView(strip, pathname);
  return (
    <ul
      ref={strip}
      aria-label={label}
      data-sub-row={subRow ? "" : undefined}
      className={cn(
        "flex gap-1 lg:mt-0.5 lg:mb-1.5 lg:ml-[21px] lg:flex-col lg:gap-0 lg:border-l lg:border-white/10",
        stripClass,
        subRow && subRowClass,
        className,
      )}
    >
      {children}
    </ul>
  );
}

function ProjectTabs({ projectId, pathname }: { projectId: string; pathname: string }) {
  const t = useTranslations("sidebar.projectTabs");

  return (
    <div data-sub-row="" className={cn("max-lg:flex max-lg:items-center max-lg:gap-1 lg:contents", subRowClass)}>
      {/* Below `lg` the project layout's "← Volver a proyectos" gives way to this arrow (and, like it,
          to a page's own way back). */}
      <ProjectsBackLink
        label={t("backToProjects")}
        iconOnly
        className="grid min-h-11 min-w-11 flex-none place-items-center rounded-full text-rail-muted transition-colors hover:text-rail-foreground lg:hidden"
      />
      <SubList label={t("label")} pathname={pathname} className="max-lg:min-w-0 max-lg:flex-1">
        {PROJECT_TABS.map((tab) => {
          const href = `/dashboard/projects/${projectId}${tab.path}`;
          // A tab's own pages (e.g. a chapter under Obra) keep it current.
          const active = pathname === href || (tab.path !== "" && pathname.startsWith(`${href}/`));
          return (
            <li key={tab.key} className="flex-none">
              <Link href={href} className={subLinkClass(active)} aria-current={active ? "page" : undefined}>
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </SubList>
    </div>
  );
}
