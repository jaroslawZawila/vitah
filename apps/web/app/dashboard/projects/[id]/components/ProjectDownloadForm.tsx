"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { MAX_EXPORT_NAME, type ProjectExportInfo } from "@repo/core/contract";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFormat } from "@/lib/format";

function exportUrl(projectId: string, { part, deleted, name }: { part: number; deleted: boolean; name: string }) {
  const query = new URLSearchParams({ part: String(part) });
  if (deleted) query.set("deleted", "1");
  if (name) query.set("name", name);
  return `/api/v1/projects/${projectId}/export?${query}`;
}

/**
 * Presentational: what a download of the project holds and what its ZIP is called. Plain links: the browser saves
 * each ZIP as it arrives. A big project comes in several.
 */
export default function ProjectDownloadForm({
  projectId,
  info,
  onClose,
}: {
  projectId: string;
  info: ProjectExportInfo;
  onClose: () => void;
}) {
  const t = useTranslations("projectDetailPage.export");
  const format = useFormat();
  const [name, setName] = useState(info.name);
  const [wantsDeleted, setWantsDeleted] = useState(false);
  const size = (wantsDeleted && info.withDeleted) || info.size;
  const several = size.parts.length > 1;

  const facts = [
    [t("sizeLabel"), format.fileSize(size.sizeBytes)],
    [t("contentLabel"), t("content", { count: size.files })],
    [t("lastLabel"), info.last ? [format.dateTime(info.last.at), info.last.by].filter(Boolean).join(" · ") : t("never")],
  ];

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <Field>
        <Label htmlFor="export-name">{t("name")}</Label>
        <div className="relative">
          {/* Left blank, the ZIP takes the name it is offered with. */}
          <Input
            id="export-name"
            className="pr-12"
            value={name}
            placeholder={info.name}
            maxLength={MAX_EXPORT_NAME}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
            .zip
          </span>
        </div>
      </Field>
      <dl className="divide-y rounded-lg border px-3.5">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-2.5 text-sm">
            <dt className="flex-none text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right font-semibold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {info.withDeleted && (
        <label className="flex min-h-7 cursor-pointer items-center gap-2.5 text-sm pointer-coarse:min-h-11">
          <input
            type="checkbox"
            className="size-[18px] flex-none accent-primary"
            checked={wantsDeleted}
            onChange={(e) => setWantsDeleted(e.target.checked)}
          />
          {t("includeDeleted")}
        </label>
      )}
      <p className="text-meta text-muted-foreground">
        {t("internal")}
        {several && ` ${t("severalParts", { parts: size.parts.length })}`}
      </p>
      <FormActions className="md:flex-wrap">
        <Button type="button" variant="outline" onClick={onClose}>
          {t("cancel")}
        </Button>
        {size.parts.map((part, i) => (
          <a
            key={i}
            className={buttonVariants({ variant: several ? "outline" : "default" })}
            href={exportUrl(projectId, { part: i + 1, deleted: wantsDeleted, name: name.trim() })}
            download
            // Several parts: the dialog stays for the next one.
            onClick={several ? undefined : onClose}
          >
            <Download aria-hidden />
            {several ? t("part", { part: i + 1, parts: size.parts.length, size: format.fileSize(part.sizeBytes) }) : t("download")}
          </a>
        ))}
      </FormActions>
    </div>
  );
}
