import { BACK_TEXT, firstLoadAssets, type HomeBuild } from "../home-build";
import { viewerBoot, type BootConfig } from "./boot";

export type ViewerTexts = BootConfig["texts"] & { title: string; back: string };

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** JSON that can sit inside a <script> without ending it. */
const inlineJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

/**
 * A home's tour as one HTML page of its own (not a React page: the viewer
 * owns the whole document, its CSS would leak into the portal's): the
 * export's markup and CSS, the loader inline, the viewer as a module script
 * from where the files are (`base`), both scripts and the style with this
 * request's nonce (the page policy, proxy.ts). `style` is the finish style
 * asked for (`?estilo=`): its lighting is downloaded with the rest.
 */
export function viewerDocument({
  home,
  base,
  nonce,
  style,
  texts: { title, back, ...texts },
}: {
  home: HomeBuild;
  base: string;
  nonce: string;
  style: string | null;
  texts: ViewerTexts;
}): string {
  const { index, meta, geo, packs } = home;
  const config: BootConfig = { base, index, meta, geo, packs, first: firstLoadAssets(home, style), texts };
  const n = escapeHtml(nonce);

  return [
    "<!DOCTYPE html>",
    '<html lang="es">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">',
    `<title>${escapeHtml(title)}</title>`,
    `<style nonce="${n}">${home.css}</style>`,
    `<script nonce="${n}">(${viewerBoot.toString()})(${inlineJson(config)})</script>`,
    `<script type="module" id="viewer" nonce="${n}" src="${escapeHtml(`${base}/${home.viewer.file}`)}"></script>`,
    "</head>",
    "<body>",
    home.markup.replaceAll(BACK_TEXT, escapeHtml(back)),
    "</body>",
    "</html>",
  ].join("\n");
}
