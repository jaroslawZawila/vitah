import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "../../auth";
import { signOutAction } from "../actions/auth";
import { changePasswordAction } from "../actions/users";
import BrandMark, { BrandScreen } from "../components/BrandMark";
import ChooseOwnPassword from "./ChooseOwnPassword";
import { nextPage } from "./next-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account.choosePassword");
  return { title: t("title") };
}

/**
 * Where a staff member whose password an admin chose (creating the account or
 * resetting it) is sent from every dashboard page (`proxy.ts`) until they
 * choose their own. Signed out, the login page. It doesn't send anyone on by
 * itself: changing the password re-renders this page in the action's answer,
 * which must still show the outcome (or the way to sign in again).
 */
export default async function PasswordPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const session = await auth();
  if (!session?.user) redirect("/");
  const t = await getTranslations("login");

  return (
    <BrandScreen>
      <BrandMark large descriptor={t("descriptor")} />
      <ChooseOwnPassword
        next={nextPage((await searchParams).next)}
        onSubmit={changePasswordAction}
        onSignOut={signOutAction}
      />
    </BrandScreen>
  );
}
