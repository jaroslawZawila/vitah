"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import type { ProjectExportInfo } from "@repo/core/contract";
import { buttonVariants } from "@/components/ui/button";
import { cardVariants } from "@/components/ui/card";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";

const exportUrl = (projectId: string, part: number, deleted: boolean) =>
  `/api/v1/projects/${projectId}/export?part=${part}${deleted ? "&deleted=1" : ""}`;

/**
 * Presentational: an admin downloads everything of the project, for the company's own archive. Plain links: the
 * browser saves each ZIP as it arrives. A big project comes in several.
 */
export default function ProjectExportCard({ projectId, info }: { projectId: string; info: ProjectExportInfo }) {
  const t = useTranslations("projectDetailPage.export");
  const format = useFormat();
  const [wantsDeleted, setWantsDeleted] = useState(false);
  const deleted = wantsDeleted && info.withDeleted !== null;
  const size = (deleted && info.withDeleted) || info.size;
  const several = size.parts.length > 1;

  return (
    <section className={cardVariants()} aria-labelledby="project-export-title">
      <h2 id="project-export-title">{t("title")}</h2>
      <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
        <p>{t("intro")}</p>
        <p>{t("internal")}</p>
      </div>
      <p className="text-sm">
        {t("size", { count: size.files, size: format.fileSize(size.sizeBytes) })}
        {several && ` ${t("severalParts", { parts: size.parts.length })}`}
      </p>
      {info.withDeleted && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            className="size-[18px] accent-primary"
            checked={wantsDeleted}
            onChange={(e) => setWantsDeleted(e.target.checked)}
          />
          {t("includeDeleted")}
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {size.parts.map((part, i) => (
          <a key={i} className={cn(buttonVariants({ variant: "outline" }), "w-full sm:w-auto")} href={exportUrl(projectId, i + 1, deleted)} download>
            <Download aria-hidden />
            {several ? t("part", { part: i + 1, parts: size.parts.length, size: format.fileSize(part.sizeBytes) }) : t("download")}
          </a>
        ))}
      </div>
      <p className="text-meta text-muted-foreground">
        {info.last ? t(info.last.by ? "last" : "lastUnknown", { at: format.dateTime(info.last.at), by: info.last.by ?? "" }) : t("never")}
      </p>
    </section>
  );
}
