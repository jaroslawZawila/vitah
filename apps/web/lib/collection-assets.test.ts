import { describe, expect, it } from "vitest";
import { collectionAssetsOrigin, collectionAssetsUrl } from "./collection-assets";

const STORE = "https://abc123.public.blob.vercel-storage.com/coleccion";

describe("where the collection's tours load from", () => {
  it("is the store set for the deployment, without a trailing slash", () => {
    expect(collectionAssetsUrl({ COLLECTION_ASSETS_URL: `${STORE}/`, NODE_ENV: "production" })).toBe(STORE);
    expect(collectionAssetsOrigin({ COLLECTION_ASSETS_URL: STORE })).toBe("https://abc123.public.blob.vercel-storage.com");
  });

  it("is the files the build wrote under public/ in development, once it has", () => {
    expect(collectionAssetsUrl({ NODE_ENV: "development" }, () => true)).toBe("/coleccion-assets");
    expect(collectionAssetsUrl({ NODE_ENV: "development" }, () => false)).toBeNull();
    // Same origin: nothing to add to the page policy.
    expect(collectionAssetsOrigin({ NODE_ENV: "development" })).toBeNull();
  });

  it("is nowhere otherwise, which hides the collection", () => {
    expect(collectionAssetsUrl({ NODE_ENV: "production" })).toBeNull();
    expect(collectionAssetsUrl({ NODE_ENV: "production", COLLECTION_ASSETS_URL: " " })).toBeNull();
    expect(collectionAssetsOrigin({ NODE_ENV: "production" })).toBeNull();
  });

  it("refuses an address that isn't https, or isn't one", () => {
    expect(collectionAssetsUrl({ COLLECTION_ASSETS_URL: "http://example.com/coleccion" })).toBeNull();
    expect(collectionAssetsUrl({ COLLECTION_ASSETS_URL: "javascript:alert(1)" })).toBeNull();
    expect(collectionAssetsUrl({ COLLECTION_ASSETS_URL: "https://" })).toBeNull();
    expect(collectionAssetsUrl({ COLLECTION_ASSETS_URL: "https://host:99999/coleccion" })).toBeNull();
    expect(collectionAssetsOrigin({ COLLECTION_ASSETS_URL: "https://host:99999/coleccion" })).toBeNull();
  });

  it("writes the address one way, whatever its case", () => {
    const env = { COLLECTION_ASSETS_URL: "HTTPS://ABC123.public.blob.vercel-storage.com/coleccion" };
    expect(collectionAssetsUrl(env)).toBe("https://abc123.public.blob.vercel-storage.com/coleccion");
    expect(collectionAssetsOrigin(env)).toBe("https://abc123.public.blob.vercel-storage.com");
  });
});
