import { describe, expect, it } from "vitest";
import { BACK_TEXT as PAGE_BACK_TEXT } from "../app/coleccion/home-build";
import { BACK_TEXT, VIEWER_PATCHES, manifestModule, packOf, splitExport } from "./build.mjs";

const STYLES = ["nordic", "medit"];
/** A viewer with every patched snippet once. */
const ALL_PATCHES = VIEWER_PATCHES.map(([from]) => from).join(";");
const b64 = (text) => Buffer.from(text).toString("base64");

/** A tiny export with the generator's shape: every patched snippet once, three textures. */
function fakeExport({ viewer = ALL_PATCHES } = {}) {
  const textures = ["GRASS", "LM-NORDIC", "LM-MEDIT"];
  const index = { grass_c: [0, 5], lm0_nordic: [5, 9], lm0_medit: [14, 8] };
  return [
    "<!DOCTYPE html><html><head><style>",
    "#c{display:block}",
    "</style></head><body>",
    '<canvas id="c"></canvas><div id="start"><div id="card" class="panel"><h1>Casa</h1></div></div>',
    `<script type="application/octet-stream" id="a-meta">${b64("META")}</script>`,
    '<script type="application/json" id="a-walls">{"pb":[[1,2]]}</script>',
    `<script type="application/json" id="a-texidx">${JSON.stringify(index)}</script>`,
    `<script type="application/octet-stream" id="a-geo">\n${b64("GEO")}\n</script>`,
    `<script type="application/octet-stream" id="a-tex">${b64(textures.join(""))}</script>`,
    `<script type="module">vf=${JSON.stringify(STYLES)};e=vf.includes(Ma.get("estilo"))?Ma.get("estilo"):"medit";${viewer}</script>`,
    "</body></html>",
  ].join("\n");
}

const text = (file) => Buffer.from(file.bytes).toString();

describe("splitting a tour's export", () => {
  it("puts each style's lighting in its own pack and the rest in the shared one", () => {
    expect(packOf("lm3_urban", ["urban"])).toBe("urban");
    expect(packOf("lv0_medit", ["urban", "medit"])).toBe("medit");
    expect(packOf("lm0_other", ["urban"])).toBe("shared");
    expect(packOf("floor_c", ["urban"])).toBe("shared");
  });

  it("writes the packs, the index pointing into them and the data as bytes", () => {
    const { files, manifest } = splitExport(fakeExport(), "casa");
    const byFile = Object.fromEntries(files.map((f) => [f.file, f]));

    expect(manifest.styles).toEqual(STYLES);
    expect(manifest.defaultStyle).toBe("medit");
    expect(Object.keys(manifest.packs)).toEqual(["shared", "nordic", "medit"]);
    expect(text(byFile[manifest.packs.shared.file])).toBe("GRASS");
    expect(text(byFile[manifest.packs.nordic.file])).toBe("LM-NORDIC");
    expect(text(byFile[manifest.packs.medit.file])).toBe("LM-MEDIT");
    expect(JSON.parse(text(byFile[manifest.index.file]))).toEqual({
      walls: { pb: [[1, 2]] },
      tex: { grass_c: ["shared", 0, 5], lm0_nordic: ["nordic", 0, 9], lm0_medit: ["medit", 0, 8] },
    });
    expect(text(byFile[manifest.geo.file])).toBe("GEO");
    expect(text(byFile[manifest.meta.file])).toBe("META");
    expect(manifest.geo.size).toBe(3);
  });

  it("names each file by its content", () => {
    const { manifest } = splitExport(fakeExport(), "casa");
    const again = splitExport(fakeExport(), "casa").manifest;
    const other = splitExport(fakeExport({ viewer: `${ALL_PATCHES};x` }), "casa").manifest;

    expect(manifest.geo.file).toMatch(/^geo\.[0-9a-f]{12}\.bin$/);
    expect(again.viewer.file).toBe(manifest.viewer.file);
    expect(other.viewer.file).not.toBe(manifest.viewer.file);
    expect(other.geo.file).toBe(manifest.geo.file);
  });

  it("patches the viewer to read its data through the page's loader", () => {
    const { files, manifest } = splitExport(fakeExport(), "casa");
    const viewer = text(files.find((f) => f.file === manifest.viewer.file));

    for (const [from, to] of VIEWER_PATCHES) {
      expect(viewer).toContain(to);
      expect(viewer).not.toContain(from);
    }
    expect(viewer).not.toContain("atob");
  });

  it("fails, naming it, when a patch no longer matches the export", () => {
    const [first, ...rest] = VIEWER_PATCHES.map(([from]) => from);
    expect(() => splitExport(fakeExport({ viewer: rest.join(";") }), "casa")).toThrow(/matches 0 times/);
    expect(() => splitExport(fakeExport({ viewer: [first, first, ...rest].join(";") }), "casa")).toThrow(
      /matches 2 times/,
    );
  });

  it("keeps the export's markup and CSS, without its scripts, a way back to the collection on its start card", () => {
    const { manifest } = splitExport(fakeExport(), "casa");

    expect(manifest.css).toMatch(/^#c\{display:block\}\n#back\{/);
    expect(manifest.markup).toContain(`<div id="card" class="panel"><a id="back" href="/coleccion">${BACK_TEXT}</a><h1>`);
    expect(manifest.markup).not.toContain("<script");
    // The page fills in the same placeholder.
    expect(BACK_TEXT).toBe(PAGE_BACK_TEXT);
  });

  it("fails when the export has no start card to put it on", () => {
    expect(() => splitExport(fakeExport().replace('id="card"', 'id="intro"'), "casa")).toThrow(/markup patch/);
  });

  it("writes the manifest as a typed module", () => {
    const source = manifestModule({ slug: "casa" });

    expect(source).toContain('import type { HomeBuild } from "../home-build";');
    expect(source).toContain('"slug": "casa"');
    expect(source).toContain("export default home;");
  });
});
