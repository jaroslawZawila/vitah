"use client";

// Container for the project's "Jefe de obra" tile (General tab): the only part that calls server actions. One of the
// active staff users; the client's app shows their name, phone and email on Contacto. Admins and managers pick them.

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ContactError, ProjectSiteManager } from "@repo/core/contract";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { ActionState } from "../../../../actions/run";
import { setSiteManagerAction } from "../../../../actions/contact";
import FormError from "../../../components/FormError";
import { useObraAction } from "./obra/useObraAction";
import PersonTile from "./PersonTile";

export default function SiteManagerTile({ projectId, data }: { projectId: string; data: ProjectSiteManager }) {
  const t = useTranslations("projectDetailPage.siteManager");
  const { siteManager: current, options } = data;
  const currentId = current?.id ?? "";
  const [open, setOpen] = useState(false);
  const [chosenId, setChosenId] = useState(currentId);
  const { state, pending, run, reset } = useObraAction<ActionState<ContactError>>();
  const chosen = options.find((option) => option.id === chosenId);

  /** Opens on who it is now, whatever was picked and left before. Stays while it saves: a refusal is said in it. */
  function toggle(next: boolean) {
    if (pending) return;
    setChosenId(currentId);
    reset();
    setOpen(next);
  }

  const panel = (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => setSiteManagerAction(projectId, chosenId || null), () => setOpen(false));
      }}
    >
      <Field>
        <Label htmlFor="site-manager">{t("title")}</Label>
        <NativeSelect id="site-manager" autoFocus value={chosenId} onChange={(event) => setChosenId(event.target.value)}>
          <NativeSelectOption value="">{t("none")}</NativeSelectOption>
          {options.map((option) => (
            <NativeSelectOption key={option.id} value={option.id}>
              {option.name ? `${option.name} — ${option.email}` : option.email}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {chosen && <FieldDescription>{t(chosen.phone ? "seenByClient" : "noPhoneHint")}</FieldDescription>}
      </Field>
      <FormError namespace="projectDetailPage.siteManager.errors" error={state?.error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="outline" disabled={pending} onClick={() => toggle(false)}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={pending || chosenId === currentId}>
          {pending ? t("saving") : t("save")}
        </Button>
      </div>
    </form>
  );

  return (
    <PersonTile
      label={t("title")}
      name={current && (current.name || current.email)}
      none={t("none")}
      detail={<span className="text-muted-foreground">{current?.phone || t("noPhone")}</span>}
      editor={{ label: t("change"), pick: t("pick"), open, onOpenChange: toggle, panel }}
    />
  );
}
