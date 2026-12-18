import { notFound, redirect } from "next/navigation";
import { createTranslator } from "next-intl";
import { collectionAssetsUrl } from "../../../lib/collection-assets";
import { nonceOf } from "../../../lib/security-headers.js";
import messages from "../../../messages/es.json";
import { findHome } from "../homes";
import { viewerDocument } from "./document";

// GET /coleccion/:slug → the home's 3D tour, a page of its own (document.ts).
// Signed out too. In Spanish whatever the language: the viewer's controls and
// the model's rooms are the export's, and it has them only in Spanish.

type Params = { params: Promise<{ slug: string }> };

export async function GET(request: Request, { params }: Params) {
  const { slug } = await params;
  const home = findHome(slug);
  const assets = collectionAssetsUrl();
  // Hidden collection: nothing there. A home no longer in it (an old link): the list.
  if (!assets) notFound();
  if (!home) redirect("/coleccion");

  const t = createTranslator({ locale: "es", messages, namespace: "collection" });
  const html = viewerDocument({
    home: home.build,
    base: `${assets}/${home.build.slug}`,
    nonce: nonceOf(request.headers) ?? "",
    style: new URL(request.url).searchParams.get("estilo"),
    texts: {
      title: t("viewer.title", { name: t(`homes.${home.key}.name`) }),
      back: t("viewer.back"),
      downloading: t("viewer.downloading", { percent: "{percent}" }),
      failed: t("viewer.failed"),
      crashed: t("viewer.crashed", { reason: "{reason}" }),
    },
  });

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // The nonce is this response's alone.
      "Cache-Control": "private, no-store",
    },
  });
}
