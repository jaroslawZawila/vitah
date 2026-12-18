import Link from "next/link";
import { useTranslations } from "next-intl";
import { collectionAssetsUrl } from "../lib/collection-assets";
import { legalLinks } from "../lib/legal-links";
import { cn } from "../lib/utils";
import BrandMark, { BrandScreen } from "./components/BrandMark";
import { LoginForm } from "./components/LoginForm";
import { touchLink } from "./dashboard/components/touch";

export default function LoginPage() {
  const t = useTranslations("login");
  const year = new Date().getFullYear();
  const links = legalLinks();
  // The collection's homes, once their tours have somewhere to load from.
  const collection = collectionAssetsUrl() !== null;

  return (
    <BrandScreen className="relative">
      <BrandMark as="h1" large descriptor={t("descriptor")} />

      <LoginForm />

      {collection && (
        <Link
          href="/coleccion"
          prefetch={false}
          className={cn(touchLink, "mt-8 text-sm text-verde-oliva-light underline-offset-4 hover:underline")}
        >
          {t("collection")}
        </Link>
      )}

      <footer className="absolute inset-x-0 bottom-6 flex flex-col items-center gap-1 px-6 text-center text-xs text-muted-foreground">
        {(links.legalNotice || links.privacy) && (
          <nav aria-label={t("legal")} className="flex gap-4">
            {links.legalNotice && (
              <a href={links.legalNotice} className="underline-offset-4 hover:underline">
                {t("legalNotice")}
              </a>
            )}
            {links.privacy && (
              <a href={links.privacy} className="underline-offset-4 hover:underline">
                {t("privacy")}
              </a>
            )}
          </nav>
        )}
        <p>{t("footer", { year })}</p>
      </footer>
    </BrandScreen>
  );
}
