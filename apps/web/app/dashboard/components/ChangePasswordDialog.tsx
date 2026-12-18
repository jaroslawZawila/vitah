"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ChangePasswordForm, { type PasswordChangeResult } from "./ChangePasswordForm";

/**
 * Presentational: the rail's "Cambiar contraseña" (`ChangePasswordForm` in a
 * dialog). Closing it forgets what was typed and the outcome: the form lives
 * inside the dialog's content, which is unmounted when closed.
 */
export default function ChangePasswordDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (form: FormData) => Promise<PasswordChangeResult>;
}) {
  const t = useTranslations("account.changePassword");
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <ChangePasswordForm
          onSubmit={onSubmit}
          cancel={
            <Button type="button" variant="outline" onClick={close}>
              {t("cancel")}
            </Button>
          }
          finish={
            <Button type="button" onClick={close}>
              {t("done")}
            </Button>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
