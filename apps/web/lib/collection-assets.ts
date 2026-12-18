// Where the collection's 3D tours keep their files (collection/README.md):
// `COLLECTION_ASSETS_URL` (https), else in development public/coleccion-assets
// once collection/build.mjs has written it. Without one the collection is
// hidden. Read on each request.

import { existsSync } from "node:fs";
import { join } from "node:path";

const LOCAL = "/coleccion-assets";

const builtLocally = () => existsSync(join(process.cwd(), "public", "coleccion-assets"));

export function collectionAssetsUrl(
  env: Record<string, string | undefined> = process.env,
  hasLocalBuild: () => boolean = builtLocally,
): string | null {
  const value = env.COLLECTION_ASSETS_URL?.trim();
  if (value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" ? `${url.origin}${url.pathname.replace(/\/+$/, "")}` : null;
    } catch {
      return null;
    }
  }
  return env.NODE_ENV === "development" && hasLocalBuild() ? LOCAL : null;
}

/** The origin the pages may fetch the tours' files from (the page policy's connect-src), if not this site. */
export function collectionAssetsOrigin(env: Record<string, string | undefined> = process.env): string | null {
  const url = collectionAssetsUrl(env, () => false);
  return url ? new URL(url).origin : null;
}
