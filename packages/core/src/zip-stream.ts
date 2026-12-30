import { Zip, ZipPassThrough } from "fflate";
import { readFile } from "./storage";

// ─── ZIPs built while they download ───────────────────────────────────────────
// A ZIP of stored files is never held whole nor stored: each file is read and
// sent on as the client takes it, so it can be larger than the function's
// memory and than an answer that isn't streamed. The files go in as they are
// (PDFs and photos are compressed already). fflate writes no Zip64: a ZIP must
// stay under 4 GB and 65,535 files, which its caller sees to.
// ─────────────────────────────────────────────────────────────────────────────

export type ZipEntry = {
  path: string;
  /** Called when its turn comes, or a little before; null: there is no such file, and the ZIP goes on without it. */
  open: () => Promise<ReadableStream<Uint8Array> | null>;
  /** When known: a small file is fetched while the ones before it are sent. */
  sizeBytes?: number;
};
/** A text the ZIP ends with, written knowing which files weren't there; null for none. */
type LastEntry = (missing: string[]) => { path: string; text: string } | null;

/** Files of the store, as entries. */
export const storedFiles = (files: { path: string; pathname: string; sizeBytes: number }[]): ZipEntry[] =>
  files.map(({ path, pathname, sizeBytes }) => ({ path, sizeBytes, open: () => readFile(pathname) }));

/**
 * How many files are fetched ahead, and up to what size. Asking the store for
 * a file takes longer than sending a small one: one by one, a project's
 * thousands of photos would not fit in the time a download has. They wait in
 * memory, never as open connections, which the store would close meanwhile.
 */
const AHEAD = 8;
const AHEAD_MAX_BYTES = 4 * 1024 * 1024;

/** A name safe as one segment of a path in a ZIP, on Windows too, at most `max` characters. */
export function zipName(raw: string, { max = 120 } = {}) {
  const clean = raw
    .normalize("NFC")
    .replace(/\s*:\s+/g, " - ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  // Cut by characters, so an emoji is never split. Windows drops trailing dots and spaces; a leading dot hides the file ("..": the folder above).
  return [...clean].slice(0, max).join("").replace(/^[. ]+|[. ]+$/g, "") || "sin nombre";
}

/** A text file for a ZIP, with the mark that makes Excel and Windows read it as UTF-8. */
export const textFile = (text: string) => new Blob([`\uFEFF${text}`]).stream();

/** The entries in order, the small ones among the next few already on their way. */
async function* openedInOrder(entries: ZipEntry[]) {
  const ahead = new Map<ZipEntry, Promise<ReadableStream<Uint8Array> | null>>();
  for (const [i, entry] of entries.entries()) {
    for (const next of entries.slice(i, i + AHEAD)) {
      if (ahead.has(next) || next.sizeBytes === undefined || next.sizeBytes > AHEAD_MAX_BYTES) continue;
      const fetched = next.open().then(async (stream) => stream && new Blob([await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer()]).stream());
      // A failure is met when its turn comes; nobody may be left to meet it if the client leaves first.
      fetched.catch(() => {});
      ahead.set(next, fetched);
    }
    const stream = await (ahead.get(entry) ?? entry.open());
    ahead.delete(entry);
    yield { path: entry.path, stream };
  }
}

async function* zipChunks(entries: ZipEntry[], last?: LastEntry): AsyncGenerator<Uint8Array> {
  let ready: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failure = error;
    else ready.push(chunk);
  });
  const flush = () => {
    if (failure) throw failure;
    const chunks = ready;
    ready = [];
    return chunks;
  };
  async function* add(path: string, stream: ReadableStream<Uint8Array>) {
    const file = new ZipPassThrough(path);
    zip.add(file);
    const reader = stream.getReader();
    try {
      for (let read = await reader.read(); !read.done; read = await reader.read()) {
        file.push(read.value);
        yield* flush();
      }
    } finally {
      // The client left halfway, or the read failed: let go of the stored file.
      await reader.cancel().catch(() => {});
    }
    file.push(new Uint8Array(0), true);
    yield* flush();
  }

  const missing: string[] = [];
  for await (const { path, stream } of openedInOrder(entries)) {
    if (stream) yield* add(path, stream);
    else missing.push(path);
  }
  const end = last?.(missing);
  if (end) yield* add(end.path, textFile(end.text));
  zip.end();
  yield* flush();
}

/**
 * A ZIP of `entries`, in order, and `last`. A file that can't be read (not one
 * that isn't there) breaks the download off: the browser says it failed,
 * rather than leaving a ZIP that looks whole.
 */
export function zipStream(entries: ZipEntry[], last?: LastEntry): ReadableStream<Uint8Array> {
  const chunks = zipChunks(entries, last);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}
