import { useTranslations } from "next-intl";
import { legalLinks } from "../lib/legal-links";
import { LoginForm } from "./components/LoginForm";

export default function LoginPage() {
  const t = useTranslations("login");
  const year = new Date().getFullYear();
  const links = legalLinks();

  return (
    <main className="dark relative flex min-h-svh flex-col items-center justify-center bg-grafito px-6 py-10 text-blanco-calido">
      <div className="flex flex-col items-center text-center">
        <h1 className="font-sans text-[40px] leading-none font-light tracking-[0.15em] sm:text-[56px]">ViTAH</h1>
        <p className="mt-3 text-xs tracking-[0.25em] text-verde-oliva-light uppercase">{t("descriptor")}</p>
      </div>

      <LoginForm />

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
    </main>
  );
}
