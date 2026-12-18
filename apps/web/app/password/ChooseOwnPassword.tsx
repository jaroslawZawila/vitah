"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import ChangePasswordForm, { type PasswordChangeResult } from "../dashboard/components/ChangePasswordForm";

/**
 * Presentational: the signed-in user whose password an admin chose
 * (`mustChangePassword`) chooses their own, the temporary one being the
 * current one. Once changed (this browser signed in again, without the flag),
 * "Continuar" opens the portal page that was asked for. Signing out is the
 * only other way on.
 */
export default function ChooseOwnPassword({
  next,
  onSubmit,
  onSignOut,
}: {
  /** The portal page to open once it is chosen. */
  next: string;
  onSubmit: (form: FormData) => Promise<PasswordChangeResult>;
  onSignOut: () => Promise<void>;
}) {
  const t = useTranslations("account.choosePassword");
  const router = useRouter();
  const [leaving, startLeaving] = useTransition();

  return (
    <section className="mt-12 flex w-full max-w-[380px] flex-col gap-4">
      <div className="flex flex-col gap-2 text-center">
        <h1 className="text-xl">{t("title")}</h1>
        <p className="text-sm text-pretty text-muted-foreground">{t("description")}</p>
      </div>
      <ChangePasswordForm
        onSubmit={onSubmit}
        currentLabel={t("current")}
        cancel={
          <Button type="button" variant="outline" disabled={leaving} onClick={() => startLeaving(() => onSignOut())}>
            {t("signOut")}
          </Button>
        }
        finish={
          <Button type="button" onClick={() => router.replace(next)}>
            {t("continue")}
          </Button>
        }
      />
    </section>
  );
}
