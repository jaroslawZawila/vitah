import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { textFile, zipName, zipStream, type ZipEntry } from "../src/zip-stream";

const entry = (path: string, text: string): ZipEntry => ({ path, open: async () => new Blob([text]).stream() });
const unzip = async (stream: ReadableStream<Uint8Array>) => {
  const files = unzipSync(new Uint8Array(await new Response(stream as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer()));
  return Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, strFromU8(bytes)]));
};

describe("zipStream", () => {
  it("zips the files in order, leaving out one that isn't there, accents kept", async () => {
    const gone: ZipEntry = { path: "gone.pdf", open: async () => null };
    expect(await unzip(zipStream([entry("08 Garantía/Baño.txt", "uno"), gone, entry("b.txt", ""), entry("c.txt", "tres")]))).toEqual({
      "08 Garantía/Baño.txt": "uno",
      "b.txt": "",
      "c.txt": "tres",
    });
    expect(await unzip(zipStream([]))).toEqual({});
  });

  it("opens a file only when its turn comes, and sends a big one on in pieces", async () => {
    const second = vi.fn(entry("b", "b").open);
    let pieces = 0;
    const big = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pieces++ < 50) controller.enqueue(new Uint8Array(1000));
        else controller.close();
      },
    });
    const reader = zipStream([{ path: "a", open: async () => big }, { path: "b", open: second }]).getReader();
    await reader.read();
    await reader.read();
    expect(pieces).toBeLessThan(10);
    expect(second).not.toHaveBeenCalled();
    while (!(await reader.read()).done);
    expect(second).toHaveBeenCalledOnce();
  });

  it("fetches the next small files meanwhile, a few at a time, and never a big one", async () => {
    const opened: string[] = [];
    const file = (path: string, sizeBytes: number): ZipEntry => ({ path, sizeBytes, open: async () => (opened.push(path), new Blob([path]).stream()) });
    const small = Array.from({ length: 12 }, (_, i) => file(`s${i}`, 100));
    const files = [small[0]!, file("big", 50_000_000), ...small.slice(1)];
    const reader = zipStream(files).getReader();
    await reader.read();
    expect(opened).toContain("s1");
    expect(opened).not.toContain("big");
    expect(opened.length).toBeLessThan(10);
    await reader.cancel();
    expect(Object.keys(await unzip(zipStream(files)))).toEqual(files.map((f) => f.path));
  });

  it("ends with a text that knows which files weren't there", async () => {
    const gone: ZipEntry = { path: "gone.pdf", sizeBytes: 1, open: async () => null };
    expect(await unzip(zipStream([gone, entry("a", "a")], (missing) => ({ path: "fin.txt", text: missing.join() })))).toEqual({ a: "a", "fin.txt": "gone.pdf" });
    expect(await unzip(zipStream([entry("a", "a")], () => null))).toEqual({ a: "a" });
  });

  it("breaks off when a file can't be read, rather than ending as if whole", async () => {
    for (const sizeBytes of [undefined, 1]) {
      const broken = zipStream([entry("a", "a"), { path: "b", sizeBytes, open: async () => Promise.reject(new Error("store down")) }]);
      await expect(new Response(broken as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer()).rejects.toThrow("store down");
    }
  });

  it("lets go of the stored file when the client leaves", async () => {
    const cancelled = vi.fn();
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(10)), cancel: cancelled });
    const reader = zipStream([{ path: "a", open: async () => endless }]).getReader();
    await reader.read();
    await reader.cancel();
    expect(cancelled).toHaveBeenCalledOnce();
  });
});

describe("zipName", () => {
  it("makes one safe path segment of any text", () => {
    expect(zipName('Factura 12/2026: "acero"?')).toBe("Factura 12-2026 - -acero-");
    expect(zipName("..")).toBe("sin nombre");
    expect(zipName("../../etc/passwd")).toBe("-..-etc-passwd");
    expect(zipName("  Rev.\n 1.  ")).toBe("Rev.- 1");
    expect(zipName("🏠🏠🏠", { max: 2 })).toBe("🏠🏠");
  });

  it("marks a text file as UTF-8", async () => {
    expect([...new Uint8Array(await new Response(textFile("ñ")).arrayBuffer())]).toEqual([0xef, 0xbb, 0xbf, 0xc3, 0xb1]);
  });
});
