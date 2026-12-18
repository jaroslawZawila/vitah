import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCRIPT_POLICY_HEADER } from "../../../lib/security-headers.js";
import { HOMES } from "../homes";
import { GET } from "./route";

const STORE = "https://abc123.public.blob.vercel-storage.com/coleccion";
const home = HOMES[0]!.build;

/** Opens the tour, with the policy proxy.ts would have put on the request (none: `nonce` null). */
function open(slug: string, { nonce = "bm9uY2UtZm9yLXRlc3Q=" as string | null, query = "" } = {}) {
  const headers: Record<string, string> = nonce
    ? { [SCRIPT_POLICY_HEADER]: `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'` }
    : {};
  return GET(new Request(`http://localhost/coleccion/${slug}${query}`, { headers }), { params: Promise.resolve({ slug }) });
}

/** The first view's files as the inline loader gets them. */
const firstFiles = (html: string) =>
  (JSON.parse(/"first":(\[[^\]]*\])/.exec(html)![1]!) as { file: string }[]).map((asset) => asset.file);

beforeEach(() => vi.stubEnv("COLLECTION_ASSETS_URL", STORE));
afterEach(() => vi.unstubAllEnvs());

describe("GET /coleccion/:slug", () => {
  it("serves the home's tour, its files from the store and its scripts and style with the request's nonce", async () => {
    const response = await open(home.slug);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(html).toContain(`<script type="module" id="viewer" nonce="bm9uY2UtZm9yLXRlc3Q=" src="${STORE}/${home.slug}/${home.viewer.file}">`);
    expect(html).toContain('<script nonce="bm9uY2UtZm9yLXRlc3Q=">(');
    expect(html).toContain('<style nonce="bm9uY2UtZm9yLXRlc3Q=">');
    expect(html).toContain(`"base":"${STORE}/${home.slug}"`);
    expect(html).toContain('<a id="back" href="/coleccion">← Colección</a>');
    expect(html).toContain("<title>Recorrido 3D · Vivienda unifamiliar de dos plantas · ViTAH</title>");
    expect(html).toContain('"downloading":"Descargando la vivienda… {percent} %"');
  });

  it("gives its scripts no nonce without one in the request's policy", async () => {
    const html = await (await open(home.slug, { nonce: null })).text();

    expect(html).toContain('<script nonce="">');
  });

  it("downloads the lighting of the style asked for (?estilo=), the default's for one it doesn't have", async () => {
    const other = home.styles.find((style) => style !== home.defaultStyle)!;

    expect(firstFiles(await (await open(home.slug)).text())).toContain(home.packs[home.defaultStyle]!.file);
    const asked = firstFiles(await (await open(home.slug, { query: `?estilo=${other}` })).text());
    expect(asked).toContain(home.packs[other]!.file);
    expect(asked).not.toContain(home.packs[home.defaultStyle]!.file);
    expect(firstFiles(await (await open(home.slug, { query: "?estilo=gotico" })).text())).toContain(
      home.packs[home.defaultStyle]!.file,
    );
  });

  it("names no owner or place: the tours are anonymised", async () => {
    for (const { build } of HOMES) {
      const html = await (await open(build.slug)).text();
      expect(html.toLowerCase()).not.toMatch(/somo|parcela|planos definitivos/);
    }
  });

  it("sends a home no longer in the collection (an old link) to the collection", async () => {
    await expect(open("otra-casa")).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT;replace;\/coleccion;307;/) });
  });

  it("is not found while the tours' files have nowhere to come from", async () => {
    vi.stubEnv("COLLECTION_ASSETS_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    await expect(open(home.slug)).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});
