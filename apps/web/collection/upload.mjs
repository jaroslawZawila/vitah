// Puts a home's built tour files in the collection's public Blob store and
// prints the COLLECTION_ASSETS_URL to set on Vercel.
//
//   COLLECTION_BLOB_READ_WRITE_TOKEN=… node collection/upload.mjs <slug>
//
// See collection/README.md.

import { put } from "@vercel/blob";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const YEAR = 365 * 24 * 60 * 60;
const TYPES = { ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".bin": "application/octet-stream" };

async function main([slug]) {
  // A one-off, run by hand: not a build input.
  // eslint-disable-next-line turbo/no-undeclared-env-vars
  const token = process.env.COLLECTION_BLOB_READ_WRITE_TOKEN;
  if (!slug || !token) throw new Error("Usage: COLLECTION_BLOB_READ_WRITE_TOKEN=… node collection/upload.mjs <slug>");

  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "coleccion-assets", slug);
  const files = readdirSync(dir).filter((file) => TYPES[extname(file)]);
  if (files.length === 0) throw new Error(`Nothing to upload in ${dir}: run collection/build.mjs first`);

  const blobs = await Promise.all(
    files.map((file) => {
      const bytes = readFileSync(join(dir, file));
      return put(`coleccion/${slug}/${file}`, bytes, {
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: YEAR,
        contentType: TYPES[extname(file)],
        multipart: bytes.length > 1024 * 1024,
        token,
      });
    }),
  );
  for (const blob of blobs) console.log(blob.url);
  const [first] = blobs;
  console.log(`\nCOLLECTION_ASSETS_URL=${first.url.slice(0, -`/${slug}/${files[0]}`.length)}`);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
