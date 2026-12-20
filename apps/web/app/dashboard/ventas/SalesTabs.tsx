"use client";

// Ventas' pages, as tabs on top of each: Facturas y cobros · Contratos · Clientes.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

const TABS = [
  { key: "invoices", href: "/dashboard/ventas/facturas" },
  { key: "contracts", href: "/dashboard/ventas/contratos" },
  { key: "customers", href: "/dashboard/ventas/clientes" },
] as const;

export default function SalesTabs() {
  const t = useTranslations("sales.tabs");
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("label")}
      className="relative inline-flex max-w-full gap-0.5 self-start overflow-x-auto rounded-[10px] border bg-raise p-[3px]"
    >
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={pathname.startsWith(tab.href) ? "page" : undefined}
          className="inline-flex min-h-[34px] flex-none items-center rounded-[7px] px-3.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11 aria-[current=page]:bg-card aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:shadow-card"
        >
          {t(tab.key)}
        </Link>
      ))}
    </nav>
  );
}
