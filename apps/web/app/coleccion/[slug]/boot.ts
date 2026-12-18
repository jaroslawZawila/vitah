import type { HomeAsset, HomeBuild } from "../home-build";

/** What the tour's page hands its loader. */
export type BootConfig = Pick<HomeBuild, "index" | "meta" | "geo" | "packs"> & {
  /** Where the home's files are, e.g. "https://….public.blob.vercel-storage.com/coleccion/vivienda-unifamiliar". */
  base: string;
  /** The first view's data (`firstLoadAssets`): downloaded at once, their progress shown. */
  first: HomeAsset[];
  texts: {
    /** While downloading; `{percent}` is replaced. */
    downloading: string;
    /** A file of the first view didn't arrive, or the viewer's script. */
    failed: string;
    /** The viewer itself failed; `{reason}` is replaced by its error. */
    crashed: string;
  };
};

/**
 * The tour's loader, run inline in the page's <head> before the viewer
 * (collection/build.mjs patches the viewer to read its data through the
 * `window.__V` this sets up). It starts the first view's downloads at once,
 * the geometry first, and shows their progress on the export's own bar, then
 * the viewer's steps after; another style's lighting is fetched when the
 * visitor picks it. Files are kept as Blobs, so a texture is cut out of its
 * pack without copying it.
 *
 * Self-contained (the page inlines `viewerBoot.toString()`): no import or
 * outer name may be used in its body.
 */
export function viewerBoot(c: BootConfig): void {
  const total = c.first.reduce((sum, a) => sum + a.size, 0);
  const counted = new Set(c.first.map((a) => a.file));
  // What the viewer reads first, before any texture.
  const urgent = new Set([c.index.file, c.meta.file, c.geo.file]);
  const files: Record<string, Promise<Blob>> = {};
  let received = 0;
  let stage = 0;
  let said = "";
  let shown = "";
  let failed = false;

  /** Shows why the tour can't open; the first reason wins, and nothing paints over it. */
  const fail = (text: string) => {
    if (failed) return;
    failed = true;
    const prog = document.getElementById("prog");
    if (prog) prog.textContent = text;
  };

  const paint = () => {
    if (failed) return;
    const share = total ? Math.min(1, received / total) : 1;
    const width = `${Math.round((share * 0.8 + stage * 0.2) * 100)}%`;
    const text = share < 1 ? c.texts.downloading.replace("{percent}", String(Math.floor(share * 100))) : said;
    // Only when it changes: a download arrives in hundreds of chunks.
    if (`${width}|${text}` === shown) return;
    shown = `${width}|${text}`;
    const bar = document.getElementById("bar");
    const prog = document.getElementById("prog");
    if (bar) bar.style.width = width;
    if (prog) prog.textContent = text;
  };

  const load = (a: HomeAsset): Promise<Blob> =>
    (files[a.file] ??= fetch(`${c.base}/${a.file}`, { priority: urgent.has(a.file) ? "high" : "low" })
      .then(async (response) => {
        if (!response.ok || !response.body) throw new Error(String(response.status));
        const reader = response.body.getReader();
        const parts: BlobPart[] = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return new Blob(parts);
          parts.push(value);
          if (counted.has(a.file)) {
            received += value.length;
            paint();
          }
        }
      })
      .catch(() => {
        // Asked again (another style picked again), it is fetched again.
        delete files[a.file];
        if (counted.has(a.file)) fail(c.texts.failed);
        throw new Error(c.texts.failed);
      }));

  // Their failures are shown by fail(); the viewer gets them when it asks.
  c.first.forEach((a) => load(a).catch(() => {}));
  const index = load(c.index)
    .then((blob) => blob.text())
    .then((text) => JSON.parse(text) as { walls: unknown; tex: Record<string, [string, number, number]> });
  index.catch(() => {});

  // The viewer's script itself didn't load (blocked, offline).
  document.addEventListener(
    "error",
    (event) => {
      if ((event.target as Element | null)?.id === "viewer") fail(c.texts.failed);
    },
    true,
  );

  (window as unknown as { __V: unknown }).__V = {
    bin: (id: string) => {
      const a = id === "a-geo" ? c.geo : id === "a-meta" ? c.meta : null;
      if (!a) return Promise.reject(new Error(`No data block "${id}"`));
      const blob = load(a);
      // Read once: nothing here holds on to it after the viewer.
      delete files[a.file];
      return blob;
    },
    json: (key: "walls") => index.then((i) => i[key]),
    texidx: () => index.then((i) => i.tex),
    tex: (name: string) =>
      index.then((i) => {
        const [pack, offset, length] = i.tex[name] ?? [];
        const a = pack === undefined ? undefined : c.packs[pack];
        if (!a || offset === undefined || length === undefined) throw new Error(`No texture "${name}"`);
        return load(a).then((blob) => blob.slice(offset, offset + length));
      }),
    fail: (error: unknown) => fail(c.texts.crashed.replace("{reason}", error instanceof Error ? error.message : String(error))),
    progress: (fraction: number, text?: string) => {
      stage = fraction;
      if (text) said = text;
      paint();
    },
  };
}
