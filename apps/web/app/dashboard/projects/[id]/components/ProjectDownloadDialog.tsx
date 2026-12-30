"use client";

// Container for "Descargar proyecto" (admins): the only part of it that calls server actions. What the download holds
// is read each time the dialog opens, since it takes reading what names every file of the project.

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { ProjectExportInfo } from "@repo/core/contract";
import { FormMessage } from "@/components/ui/field";
import { getProjectExport } from "../../../../actions/project-export";
import Modal from "./Modal";
import ProjectDownloadForm from "./ProjectDownloadForm";

function Content({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useTranslations("projectDetailPage.export");
  const [info, setInfo] = useState<ProjectExportInfo | "failed" | null>(null);

  useEffect(() => {
    let gone = false;
    const show = (next: ProjectExportInfo | null) => {
      if (!gone) setInfo(next ?? "failed");
    };
    getProjectExport(projectId).then(show, () => show(null));
    return () => {
      gone = true;
    };
  }, [projectId]);

  if (info === "failed") return <FormMessage role="alert">{t("loadError")}</FormMessage>;
  if (!info) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("loading")}
      </p>
    );
  }
  return <ProjectDownloadForm projectId={projectId} info={info} onClose={onClose} />;
}

export default function ProjectDownloadDialog({
  projectId,
  open,
  onOpenChange,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("projectDetailPage.export");
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("title")}>
      <Content projectId={projectId} onClose={() => onOpenChange(false)} />
    </Modal>
  );
}
