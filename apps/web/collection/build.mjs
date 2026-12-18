// Splits a home's 3D tour export into what /coleccion/<slug> serves.
//
//   node collection/build.mjs collection/source/<slug>.html <slug>
//
// See collection/README.md.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Each must occur exactly once: an export that changed one fails here, never in a visitor's browser. */
function patchOnce(text, patches, what) {
  let out = text;
  for (const [from, to] of patches) {
    const count = out.split(from).length - 1;
    if (count !== 1) throw new Error(`The ${what} patch for ${JSON.stringify(from.slice(0, 40))} matches ${count} times`);
    out = out.replace(from, () => to);
  }
  return out;
}

/**
 * What the viewer's code reads inline, replaced by the loader the page runs
 * first (`window.__V`, app/coleccion/[slug]/boot.ts).
 */
export const VIEWER_PATCHES = [
  // The inline base64 blocks: now the loader's downloads (a promise).
  [
    'Mf=i=>{let t=ue(i),e=atob(t.textContent.trim()),n=new Uint8Array(e.length);for(let s=0;s<e.length;s++)n[s]=e.charCodeAt(s);return t.remove(),n}',
    "Mf=i=>__V.bin(i)",
  ],
  ["new Blob([Mf(x)])", "new Blob([await Mf(x)])"],
  ['new Blob([Mf("a-geo")])', 'new Blob([await Mf("a-geo")])'],
  // Textures: fetched by pack, cut out by the loader's own index.
  ['a=Mf("a-tex"),c=JSON.parse(ue("a-texidx").textContent)', "a=null,c=await __V.texidx()"],
  ["let[b,U]=c[x];return createImageBitmap(new Blob([a.subarray(b,b+U)],", "return createImageBitmap(new Blob([await __V.tex(x)],"],
  // The walls' outline (the plan's map).
  ['var va=JSON.parse(ue("a-walls").textContent);', 'var va=await __V.json("walls");'],
  // The progress bar: shared between the download and the viewer's own steps.
  ['ms=(i,t)=>{ue("bar").style.width=(i*100).toFixed(0)+"%",t&&(ue("prog").textContent=t)}', "ms=(i,t)=>__V.progress(i,t)"],
  // Its failure: the loader's message wins (a file that didn't arrive), else the viewer's reason.
  ['ue("prog").textContent="No se pudo iniciar el visor 3D: "+i.message', "__V.fail(i)"],
];

/** Where the page puts the way back to the collection's text (app/coleccion/[slug]/document.ts). */
export const BACK_TEXT = "%BACK%";

/** The way back to the collection, on the start card. */
export const MARKUP_PATCHES = [
  ['<div id="card" class="panel">', `<div id="card" class="panel"><a id="back" href="/coleccion">${BACK_TEXT}</a>`],
];

/** Its style, in the export's own colours. */
const BACK_CSS =
  "#back{display:inline-flex;align-items:center;min-height:44px;margin:-14px 0 2px;font-size:13px;font-weight:600;color:var(--mut);text-decoration:none}#back:hover{color:var(--ink)}#back:focus-visible{outline:2px solid var(--oak);outline-offset:2px}";

/** The inline block with this id (a `<script id=…>`), its text trimmed. */
function block(html, id) {
  const found = new RegExp(`<script type="[^"]+" id="${id}">([\\s\\S]*?)</script>`).exec(html);
  if (!found) throw new Error(`The export has no "${id}" block`);
  return found[1].trim();
}

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);

/** A file named by its content, so it can be cached for good. */
const asset = (name, ext, bytes) => ({ file: `${name}.${hash(bytes)}.${ext}`, bytes });

/** Which pack a texture goes in: a style's lighting (`lm3_urban`) its style's, the rest shared. */
export function packOf(texture, styles) {
  const lighting = /^l[mv]\d+_(\w+)$/.exec(texture);
  return lighting && styles.includes(lighting[1]) ? lighting[1] : "shared";
}

/**
 * The export split into its files and its manifest (no file written).
 * @param {string} html
 * @param {string} slug
 */
export function splitExport(html, slug) {
  const viewerCode = /<script type="module">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!viewerCode) throw new Error("The export has no viewer script");
  const styles = JSON.parse(/vf=(\[[^\]]*\])/.exec(viewerCode)?.[1] ?? "null");
  const defaultStyle = /\.get\("estilo"\):"(\w+)"/.exec(viewerCode)?.[1];
  if (!Array.isArray(styles) || !defaultStyle || !styles.includes(defaultStyle)) {
    throw new Error("The export's finish styles were not found");
  }

  // Textures: one pack shared by every style, one per style's lighting.
  const textures = Buffer.from(block(html, "a-tex"), "base64");
  const packs = Object.fromEntries(["shared", ...styles].map((pack) => [pack, { parts: [], size: 0 }]));
  const index = {};
  for (const [name, [offset, length]] of Object.entries(JSON.parse(block(html, "a-texidx")))) {
    const key = packOf(name, styles);
    const pack = packs[key];
    pack.parts.push(textures.subarray(offset, offset + length));
    index[name] = [key, pack.size, length];
    pack.size += length;
  }

  const files = {
    viewer: asset("viewer", "js", Buffer.from(patchOnce(viewerCode, VIEWER_PATCHES, "viewer"))),
    index: asset("index", "json", Buffer.from(JSON.stringify({ walls: JSON.parse(block(html, "a-walls")), tex: index }))),
    // Both stay gzip: the viewer inflates them itself (DecompressionStream).
    meta: asset("meta", "bin", Buffer.from(block(html, "a-meta"), "base64")),
    geo: asset("geo", "bin", Buffer.from(block(html, "a-geo"), "base64")),
  };
  const packFiles = Object.fromEntries(
    Object.entries(packs).map(([pack, { parts }]) => [pack, asset(`tex-${pack}`, "bin", Buffer.concat(parts))]),
  );

  const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1]?.trim();
  const markup = /<body>([\s\S]*?)<script/.exec(html)?.[1]?.trim();
  if (!css || !markup) throw new Error("The export's markup or CSS was not found");

  const refs = (map) => Object.fromEntries(Object.entries(map).map(([key, { file, bytes }]) => [key, { file, size: bytes.length }]));
  return {
    files: [...Object.values(files), ...Object.values(packFiles)],
    manifest: {
      slug,
      ...refs(files),
      packs: refs(packFiles),
      styles,
      defaultStyle,
      css: `${css}\n${BACK_CSS}`,
      markup: patchOnce(markup, MARKUP_PATCHES, "markup"),
    },
  };
}

/** The manifest as the module app/coleccion/homes/<slug>.ts. */
export function manifestModule(manifest) {
  return [
    "// Generated by collection/build.mjs from the home's export: don't edit by hand.",
    'import type { HomeBuild } from "../home-build";',
    "",
    `const home: HomeBuild = ${JSON.stringify(manifest, null, 2)};`,
    "",
    "export default home;",
    "",
  ].join("\n");
}

function main([source, slug]) {
  if (!source || !slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error("Usage: node collection/build.mjs <export.html> <slug, e.g. vivienda-unifamiliar>");
  }
  const web = join(dirname(fileURLToPath(import.meta.url)), "..");
  const { files, manifest } = splitExport(readFileSync(source, "utf8"), slug);

  const out = join(web, "public", "coleccion-assets", slug);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const { file, bytes } of files) writeFileSync(join(out, file), bytes);

  const manifestFile = join(web, "app", "coleccion", "homes", `${slug}.ts`);
  mkdirSync(dirname(manifestFile), { recursive: true });
  writeFileSync(manifestFile, manifestModule(manifest));

  for (const { file, bytes } of files) console.log(`${file.padEnd(36)} ${(bytes.length / 1e6).toFixed(2)} MB`);
  console.log(`\n${out}\n${manifestFile}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
