"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Download, Ellipsis, Pencil, Trash2 } from "lucide-react";
import type { ProjectDetail } from "../../../../actions/projects";
import { updateProject, deleteProject } from "../../../../actions/projects";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FormActions } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFormat } from "@/lib/format";
import FormError from "../../../components/FormError";
import PageHeader from "../../../components/PageHeader";
import { useConfirm } from "../../../components/useConfirm";
import ProjectDownloadDialog from "./ProjectDownloadDialog";

/** Dates are calendar dates stored at UTC midnight. */
function toInputDate(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

/**
 * The General tab's header and the project's dates (its code, client, address and stage are the strip's, above). What
 * can be done to the project is in its "⋯" menu. `canEdit` (admins and managers): change its data. `isAdmin`: also
 * download the whole project, or delete it (both admins only in core).
 */
export default function ProjectHeader({
  project,
  canEdit,
  isAdmin,
}: {
  project: ProjectDetail;
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const t = useTranslations("projectDetailPage.header");
  const format = useFormat();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const confirm = useConfirm("projectDetailPage.header.errors");
  const [form, setForm] = useState({
    address: project.address,
    startDate: toInputDate(project.startDate),
    completionDate: toInputDate(project.completionDate),
  });

  function formatDate(date: Date | null) {
    return date ? format.date(date) : t("notSet");
  }

  function handleSave() {
    startTransition(async () => {
      const result = await updateProject(project.id, form);
      if (result?.error) {
        setError(result.error);
        return;
      }
      setError(null);
      setEditing(false);
      router.refresh();
    });
  }

  function handleDelete() {
    confirm.ask({
      t,
      key: "deleteDialog",
      values: { ref: project.ref },
      destructive: true,
      action: () => deleteProject(project.id),
      onDone: () => router.push("/dashboard/projects"),
    });
  }

  if (editing) {
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <Card className="grid gap-3 sm:grid-cols-2">
          <Field className="sm:col-span-2">
            <Label htmlFor="project-address">{t("address")}</Label>
            <Input
              id="project-address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </Field>
          <Field>
            <Label htmlFor="project-start">{t("startDate")}</Label>
            <Input
              id="project-start"
              type="date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
          </Field>
          <Field>
            <Label htmlFor="project-completion">{t("completionDate")}</Label>
            <Input
              id="project-completion"
              type="date"
              value={form.completionDate}
              onChange={(e) => setForm({ ...form, completionDate: e.target.value })}
            />
          </Field>
          <div className="empty:hidden sm:col-span-2">
            <FormError namespace="projectDetailPage.header.errors" error={error} />
          </div>
          <FormActions className="sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
            >
              {t("cancel")}
            </Button>
            <Button type="button" onClick={handleSave} disabled={isPending}>
              {t("save")}
            </Button>
          </FormActions>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canEdit && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button type="button" variant="outline" size="icon" className="flex-none" aria-label={t("more")} />}
              >
                <Ellipsis aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={() => setEditing(true)}>
                  <Pencil aria-hidden />
                  {t("edit")}
                </DropdownMenuItem>
                {isAdmin && (
                  <>
                    <DropdownMenuItem onClick={() => setDownloading(true)}>
                      <Download aria-hidden />
                      {t("download")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                      <Trash2 aria-hidden />
                      {t("delete")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )
        }
      />
      <Card>
        <dl className="m-0 grid grid-cols-2 gap-3.5 sm:grid-cols-[repeat(auto-fit,minmax(160px,1fr))]">
          <div className="flex flex-col gap-1">
            <dt className="eyebrow">{t("startShort")}</dt>
            <dd className="text-[14px] font-semibold">{formatDate(project.startDate)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="eyebrow">{t("endShort")}</dt>
            <dd className="text-[14px] font-semibold">{formatDate(project.completionDate)}</dd>
          </div>
        </dl>
      </Card>
      {isAdmin && <ProjectDownloadDialog projectId={project.id} open={downloading} onOpenChange={setDownloading} />}
      {confirm.dialog}
    </>
  );
}
