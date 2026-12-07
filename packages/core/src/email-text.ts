// ─── The readable text of an e-mail (.eml) ───────────────────────────────────
// For the AI's review of a quote request's e-mails (./purchase-document-checks):
// an .eml is text (RFC 5322 + MIME), so its main headers, its text parts and
// its attachments' names come out cheaply, without a dependency. Attachments
// themselves are not read. An Outlook .msg (a binary OLE file) is not read at
// all: its review is the duplicate check only.
// ─────────────────────────────────────────────────────────────────────────────

/** What is sent at most (an e-mail thread quotes itself over and over). */
export const MAX_EMAIL_CHARS = 30_000;
const MAX_DEPTH = 6;

type Part = { headers: Map<string, string>; body: string };
type Collected = { texts: { html: boolean; text: string }[]; attachments: string[] };

/** Bytes as a "binary string", one char per byte (ISO-8859-1: TextDecoder's "latin1" is windows-1252), and back. */
const binaryOf = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
const bytesOf = (binary: string) => new Uint8Array(Buffer.from(binary, "latin1"));

function decode(bytes: Uint8Array, charset = "utf-8") {
  try {
    return new TextDecoder(charset.trim().toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

const unEscape = (text: string, mark: "=" | "%") =>
  text.replace(new RegExp(`${mark}([0-9A-Fa-f]{2})`, "g"), (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
const unQuote = (text: string) => unEscape(text, "=");

/** A header's value: raw 8-bit text as UTF-8, and its RFC 2047 encoded words (=?utf-8?B?…?=, =?iso-8859-1?Q?…?=). */
function headerText(raw: string) {
  return decode(bytesOf(raw))
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset: string, kind: string, text: string) =>
      decode(
        kind.toUpperCase() === "B" ? new Uint8Array(Buffer.from(text, "base64")) : bytesOf(unQuote(text.replace(/_/g, " "))),
        charset,
      ),
    );
}

/** A header parameter (`charset`, `boundary`, `name`, `filename`, RFC 2231's `filename*=utf-8''…` too). */
function param(value: string | undefined, name: string) {
  const match = new RegExp(`(?:^|;)\\s*${name}(\\*)?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(value ?? "");
  if (!match) return undefined;
  const found = match[2] ?? match[3] ?? "";
  if (!match[1]) return found;
  const [, charset, encoded] = /^([^']*)'[^']*'(.*)$/.exec(found) ?? [];
  if (encoded === undefined) return found;
  // Back to a UTF-8 binary string, as the other parameters are read (`headerText`).
  return binaryOf(new TextEncoder().encode(decode(bytesOf(unEscape(encoded, "%")), charset || "utf-8")));
}

function split(raw: string): Part {
  const blank = /\r?\n\r?\n/.exec(raw);
  const head = blank ? raw.slice(0, blank.index) : raw;
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    const name = line.slice(0, colon).trim().toLowerCase();
    if (colon > 0 && !headers.has(name)) headers.set(name, line.slice(colon + 1).trim());
  }
  return { headers, body: blank ? raw.slice(blank.index + blank[0].length) : "" };
}

function bodyBytes(part: Part) {
  const encoding = part.headers.get("content-transfer-encoding")?.toLowerCase();
  if (encoding === "base64") return new Uint8Array(Buffer.from(part.body.replace(/[^A-Za-z0-9+/=]/g, ""), "base64"));
  if (encoding === "quoted-printable") return bytesOf(unQuote(part.body.replace(/=\r?\n/g, "")));
  return bytesOf(part.body);
}

/** The named entities a Spanish e-mail uses (case kept: `&Aacute;` is Á); numeric ones are decoded apart. */
const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  euro: "€",
  ordf: "ª",
  ordm: "º",
  iexcl: "¡",
  iquest: "¿",
  ...Object.fromEntries(
    [..."aeiouAEIOU"].flatMap((v, i) => [
      [`${v}acute`, "áéíóúÁÉÍÓÚ"[i]!],
      [`${v}uml`, "äëïöüÄËÏÖÜ"[i]!],
    ]),
  ),
  ntilde: "ñ",
  Ntilde: "Ñ",
};

/** An HTML body's text: blocks as lines, no tags, entities decoded. */
function htmlText(html: string) {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, code: string) => {
      if (code.startsWith("#")) {
        const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n <= 0x10ffff ? String.fromCodePoint(n) : entity;
      }
      return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? entity;
    });
}

function summary(headers: Map<string, string>) {
  const fields: [string, string][] = [
    ["from", "De"],
    ["to", "Para"],
    ["cc", "Cc"],
    ["date", "Fecha"],
    ["subject", "Asunto"],
  ];
  return fields.flatMap(([name, label]) => {
    const value = headers.get(name);
    return value ? [`${label}: ${headerText(value)}`] : [];
  });
}

function collect(part: Part, depth: number, out: Collected) {
  const contentType = part.headers.get("content-type") ?? "text/plain";
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  const disposition = part.headers.get("content-disposition");
  if (type.startsWith("multipart/")) {
    const boundary = param(contentType, "boundary");
    if (!boundary || depth >= MAX_DEPTH) return;
    // Alternatives are the same body twice: its plain text, else its HTML. Other parts all count.
    const into: Collected = type === "multipart/alternative" ? { texts: [], attachments: out.attachments } : out;
    for (const piece of part.body.split(`--${boundary}`).slice(1)) {
      if (piece.startsWith("--")) break;
      collect(split(piece.replace(/^[ \t]*\r?\n/, "")), depth + 1, into);
    }
    if (into !== out) {
      const plain = into.texts.filter((t) => !t.html && t.text.trim());
      out.texts.push(...(plain.length > 0 ? plain : into.texts).map(({ text }) => ({ html: false, text })));
    }
    return;
  }
  const filename = param(disposition, "filename") ?? param(contentType, "name");
  if (type === "message/rfc822" && depth < MAX_DEPTH && !/^attachment/i.test(disposition ?? "")) {
    // A forwarded message: its headers, then its text.
    const inner = split(binaryOf(bodyBytes(part)));
    out.texts.push({ html: false, text: ["— Mensaje reenviado —", ...summary(inner.headers)].join("\n") });
    collect(inner, depth + 1, out);
    return;
  }
  if (/^attachment/i.test(disposition ?? "") || !type.startsWith("text/")) {
    if (filename) out.attachments.push(headerText(filename));
    return;
  }
  const text = decode(bodyBytes(part), param(contentType, "charset"));
  if (type === "text/html") out.texts.push({ html: true, text: htmlText(text) });
  else if (type === "text/plain") out.texts.push({ html: false, text });
}

/**
 * The text of an .eml: who, to whom, when, the subject, the attachments' names and the body (its text parts; of
 * alternatives, the plain text, else the HTML as text), at most `MAX_EMAIL_CHARS`. Null when nothing readable is in it.
 */
export function emailText(bytes: Uint8Array): string | null {
  const message = split(binaryOf(bytes));
  const out: Collected = { texts: [], attachments: [] };
  collect(message, 0, out);
  const body = out.texts
    .map(({ text: t }) => t.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim())
    .filter(Boolean)
    .join("\n\n");
  const head = [...summary(message.headers), ...(out.attachments.length > 0 ? [`Adjuntos: ${out.attachments.join(", ")}`] : [])];
  if (head.length === 0 && !body) return null;
  const text = [...head, "", body].join("\n").trim();
  return text.length > MAX_EMAIL_CHARS ? `${text.slice(0, MAX_EMAIL_CHARS)}\n[…]` : text;
}
