"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { customerName, type CustomerListItem } from "@repo/core/contract";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { stretchedLink, touchLink } from "../../../components/touch";
import { customerHref } from "./links";

/** Their app account as a pill: none, open or closed. */
export function AppPill({ app }: { app: CustomerListItem["app"] }) {
  const t = useTranslations("customers");
  return (
    <Badge variant={app === "active" ? "good" : "outline"}>
      {t(`app.state.${app}`)}
    </Badge>
  );
}

/** Presentational: Ventas › Clientes' list (a table from 768px, cards below), each opening its record. */
export default function CustomerList({
  customers,
  searched,
}: {
  customers: CustomerListItem[];
  searched: boolean;
}) {
  const t = useTranslations("customers");
  if (customers.length === 0) {
    return (
      <Card>
        <p className="text-sm text-muted-foreground">
          {searched ? t("noMatches") : t("empty")}
        </p>
      </Card>
    );
  }
  const projects = (c: CustomerListItem) =>
    c.projects.length > 0 ? c.projects.map((p) => p.ref).join(", ") : "—";
  return (
    <Card size="list">
      <ul
        className="m-0 flex list-none flex-col p-0 md:hidden"
        aria-label={t("title")}
      >
        {customers.map((c) => (
          <li
            key={c.id}
            className="relative flex flex-col gap-1.5 border-b py-3.5 last:border-b-0"
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <Link
                href={customerHref(c.id)}
                className={cn("font-semibold", stretchedLink)}
              >
                <span className="num mr-2 text-brand-ink">{c.code}</span>
                {customerName(c)}
              </Link>
              <AppPill app={c.app} />
            </span>
            <span className="text-sm text-muted-foreground">
              {[c.taxId, c.email, c.phone].filter(Boolean).join(" · ") || "—"}
            </span>
            <span className="text-meta text-muted-foreground">
              {t("table.projects")}: {projects(c)}
            </span>
          </li>
        ))}
      </ul>
      <Table className="hidden md:table">
        <TableHeader>
          <TableRow>
            <TableHead>{t("table.code")}</TableHead>
            <TableHead>{t("table.name")}</TableHead>
            <TableHead>{t("table.taxId")}</TableHead>
            <TableHead>{t("table.contact")}</TableHead>
            <TableHead>{t("table.projects")}</TableHead>
            <TableHead>{t("table.app")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {customers.map((c) => (
            <TableRow key={c.id}>
              <TableCell className="num font-semibold text-brand-ink">
                {c.code}
              </TableCell>
              <TableCell>
                <Link
                  href={customerHref(c.id)}
                  className={cn("font-medium hover:underline", touchLink)}
                >
                  {customerName(c)}
                </Link>
                {c.city && (
                  <span className="block text-meta text-muted-foreground">
                    {c.city}
                  </span>
                )}
              </TableCell>
              <TableCell className="num text-muted-foreground">
                {c.taxId ?? "—"}
              </TableCell>
              <TableCell className="whitespace-normal text-muted-foreground">
                {c.email ?? "—"}
                {c.phone && <span className="block">{c.phone}</span>}
              </TableCell>
              <TableCell className="num">{projects(c)}</TableCell>
              <TableCell>
                <AppPill app={c.app} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
