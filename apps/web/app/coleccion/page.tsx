import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { cardVariants } from "@/components/ui/card";
import { collectionAssetsUrl } from "@/lib/collection-assets";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import BrandMark, { BrandScreen } from "../components/BrandMark";
import { stretchedLink, touchLink } from "../dashboard/components/touch";
import { firstLoadBytes } from "./home-build";
import { HOMES } from "./homes";

export async function generateMetadata(): Promise<Metadata> {
  const [t, title] = await Promise.all([getTranslations("collection"), getTranslations("topbar")]);
  return { title: title("documentTitle", { label: t("title") }) };
}

/**
 * The collection (linked from the login page, signed out too): each home's
 * 3D tour as a card, opening its own page (/coleccion/<slug>, a document of
 * its own, so a plain link). 404 while the tours' files have nowhere to come
 * from (lib/collection-assets.ts).
 */
export default function CollectionPage() {
  const t = useTranslations("collection");
  const brand = useTranslations("login");
  const format = useFormat();
  if (!collectionAssetsUrl()) notFound();

  return (
    <BrandScreen className="gap-10">
      <BrandMark descriptor={brand("descriptor")} />

      <section aria-labelledby="collection-title" className="flex w-full max-w-3xl flex-col gap-6">
        <header className="flex flex-col items-center gap-2 text-center">
          <h1 id="collection-title" className="text-3xl">
            {t("title")}
          </h1>
          <p className="max-w-xl text-sm text-muted-foreground">{t("intro")}</p>
        </header>

        <ul className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(16rem,22rem))] sm:justify-center">
          {HOMES.map(({ key, build }) => (
            <li
              key={build.slug}
              className={cn(
                cardVariants(),
                "relative gap-2 transition-colors hover:border-primary has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring",
              )}
            >
              <h2 className="text-xl">
                {/* The tour is a page of its own, not one of the app's: a plain link. */}
                <a href={`/coleccion/${build.slug}`} className={cn(stretchedLink, "focus-visible:outline-none")}>
                  {t(`homes.${key}.name`)}
                </a>
              </h2>
              <p className="text-sm text-muted-foreground">{t(`homes.${key}.description`)}</p>
              <p className="text-meta text-muted-foreground">{t(`homes.${key}.facts`)}</p>
              <p className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-2 text-sm">
                <span className="font-semibold text-primary">{t("enter")}</span>
                <span className="text-meta text-muted-foreground">
                  {t("download", { size: format.fileSize(firstLoadBytes(build)) })}
                </span>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <Link href="/" className={cn(touchLink, "text-sm text-muted-foreground underline-offset-4 hover:underline")}>
        {t("back")}
      </Link>
    </BrandScreen>
  );
}
