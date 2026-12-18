// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewerBoot, type BootConfig } from "./boot";

const INDEX = JSON.stringify({
  walls: { pb: [[1, 2]] },
  tex: { grass_c: ["shared", 0, 5], floor_c: ["shared", 5, 5], lm0_medit: ["medit", 0, 4], lm0_nordic: ["nordic", 2, 3] },
});
const FILES: Record<string, string> = {
  "index.json": INDEX,
  "meta.bin": "META",
  "geo.bin": "GEOMETRY",
  "shared.bin": "GRASSFLOOR",
  "medit.bin": "MEDI",
  "nordic.bin": "NONOR",
};
const asset = (file: string) => ({ file, size: new TextEncoder().encode(FILES[file]).length });
/** The first view's files: the default style's lighting, not the other one's. */
const FIRST = ["index.json", "meta.bin", "geo.bin", "shared.bin", "medit.bin"];

const CONFIG: BootConfig = {
  base: "/assets/casa",
  index: asset("index.json"),
  meta: asset("meta.bin"),
  geo: asset("geo.bin"),
  packs: { shared: asset("shared.bin"), medit: asset("medit.bin"), nordic: asset("nordic.bin") },
  first: FIRST.map(asset),
  texts: {
    downloading: "Descargando… {percent} %",
    failed: "No se pudo descargar la vivienda.",
    crashed: "No se pudo abrir el recorrido 3D ({reason}).",
  },
};

type Loader = {
  bin: (id: string) => Promise<Blob>;
  json: (key: string) => Promise<unknown>;
  texidx: () => Promise<Record<string, unknown>>;
  tex: (name: string) => Promise<Blob>;
  progress: (fraction: number, text?: string) => void;
  fail: (error: unknown) => void;
};
const loader = () => (window as unknown as { __V: Loader }).__V;
const urls = () => fetch.mock.calls.map(([url]) => String(url).replace(`${CONFIG.base}/`, ""));
const bar = () => document.getElementById("bar")!.style.width;
const prog = () => document.getElementById("prog")!.textContent;

let fetch: ReturnType<typeof vi.fn>;
/** Files whose download never ends (to look mid-way), and files that aren't there. */
let stalled: Set<string>;
let missing: Set<string>;

beforeEach(() => {
  document.body.innerHTML = '<div id="pb"><div id="bar"></div></div><div id="prog"></div>';
  stalled = new Set();
  missing = new Set();
  fetch = vi.fn(async (url: string) => {
    const file = url.replace(`${CONFIG.base}/`, "");
    if (stalled.has(file)) return new Response(new ReadableStream({ start() {} }));
    return missing.has(file) ? new Response("", { status: 404 }) : new Response(FILES[file]);
  });
  vi.stubGlobal("fetch", fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { __V?: unknown }).__V;
});

describe("the tour's loader", () => {
  it("starts the first view's downloads at once, what the viewer reads first ahead of the textures", () => {
    viewerBoot(CONFIG);

    expect(urls().sort()).toEqual([...FIRST].sort());
    const priority = Object.fromEntries(fetch.mock.calls.map(([url, init]) => [String(url).split("/").pop(), init.priority]));
    expect(priority).toEqual({ "index.json": "high", "meta.bin": "high", "geo.bin": "high", "shared.bin": "low", "medit.bin": "low" });
  });

  it("gives the viewer its data blocks, the walls and the texture index", async () => {
    viewerBoot(CONFIG);
    const v = loader();

    expect(await (await v.bin("a-geo")).text()).toBe("GEOMETRY");
    expect(await (await v.bin("a-meta")).text()).toBe("META");
    await expect(v.bin("a-other")).rejects.toThrow(/a-other/);
    expect(await v.json("walls")).toEqual({ pb: [[1, 2]] });
    expect(Object.keys(await v.texidx())).toEqual(["grass_c", "floor_c", "lm0_medit", "lm0_nordic"]);
  });

  it("cuts each texture out of its pack, fetching another style's pack once, when asked for", async () => {
    viewerBoot(CONFIG);
    const v = loader();

    expect(await (await v.tex("floor_c")).text()).toBe("FLOOR");
    expect(await (await v.tex("lm0_medit")).text()).toBe("MEDI");
    expect(urls()).not.toContain("nordic.bin");

    expect(await (await v.tex("lm0_nordic")).text()).toBe("NOR");
    await v.tex("lm0_nordic");
    expect(urls().filter((file) => file === "nordic.bin")).toHaveLength(1);
    await expect(v.tex("missing")).rejects.toThrow(/missing/);
  });

  it("shows the download's progress, then the viewer's own steps", async () => {
    stalled.add("geo.bin");
    viewerBoot(CONFIG);
    const v = loader();
    await Promise.all([v.json("walls"), v.tex("lm0_medit"), v.tex("grass_c"), v.bin("a-meta")]);

    const total = FIRST.reduce((sum, f) => sum + asset(f).size, 0);
    const share = (total - asset("geo.bin").size) / total;
    expect(prog()).toBe(`Descargando… ${Math.floor(share * 100)} %`);
    expect(bar()).toBe(`${Math.round(share * 80)}%`);
    // The viewer's own messages wait until everything is in.
    v.progress(0.12, "Leyendo geometría…");
    expect(prog()).toMatch(/^Descargando/);
  });

  it("hands the bar to the viewer once everything is in", async () => {
    viewerBoot(CONFIG);
    const v = loader();
    await Promise.all([v.json("walls"), v.bin("a-meta"), v.bin("a-geo"), v.tex("grass_c"), v.tex("lm0_medit")]);

    v.progress(0.5, "Cargando iluminación…");
    expect(bar()).toBe("90%");
    expect(prog()).toBe("Cargando iluminación…");
    v.progress(1);
    expect(bar()).toBe("100%");
    expect(prog()).toBe("Cargando iluminación…");
  });

  it("says so when a file of the first view doesn't arrive, even before the viewer asks, and keeps saying it", async () => {
    missing.add("index.json");
    viewerBoot(CONFIG);
    const v = loader();

    await expect(v.json("walls")).rejects.toThrow("No se pudo descargar la vivienda.");
    expect(prog()).toBe("No se pudo descargar la vivienda.");
    // The viewer's own failure that follows, and its steps, paint nothing over it.
    v.fail(new Error("undefined is not iterable"));
    v.progress(0.3, "Cargando materiales…");
    expect(prog()).toBe("No se pudo descargar la vivienda.");
  });

  it("gives the viewer's own failure, with its reason", () => {
    viewerBoot(CONFIG);
    loader().fail(new Error("Error creating WebGL context."));

    expect(prog()).toBe("No se pudo abrir el recorrido 3D (Error creating WebGL context.).");
  });

  it("fetches another style's lighting again after a failed try, and keeps the bar going", async () => {
    missing.add("nordic.bin");
    viewerBoot(CONFIG);
    const v = loader();

    await expect(v.tex("lm0_nordic")).rejects.toThrow();
    missing.delete("nordic.bin");
    expect(await (await v.tex("lm0_nordic")).text()).toBe("NOR");
    expect(urls().filter((file) => file === "nordic.bin")).toHaveLength(2);
    v.progress(1, "Listo");
    expect(prog()).toBe("Listo");
  });

  it("says so when the viewer's script itself doesn't load", () => {
    viewerBoot(CONFIG);
    const script = document.createElement("script");
    script.id = "viewer";
    document.body.append(script);
    script.dispatchEvent(new Event("error"));

    expect(prog()).toBe("No se pudo descargar la vivienda.");
  });

  it("runs the same from its own source, as the page inlines it", async () => {
    new Function("c", `(${viewerBoot.toString()})(c)`)(CONFIG);

    expect(await (await loader().tex("grass_c")).text()).toBe("GRASS");
  });
});
