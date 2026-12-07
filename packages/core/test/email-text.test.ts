import { describe, expect, it } from "vitest";
import { MAX_EMAIL_CHARS, emailText } from "../src/email-text";

const bytes = (text: string) => new TextEncoder().encode(text);
const latin1 = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));

describe("the text of an .eml", () => {
  it("gives the main headers and a plain body, 8-bit UTF-8 included", () => {
    const eml = [
      "Received: from mx.example.com",
      "From: Perfiles Norte <compras@perfilesnorte.es>",
      "To: oficina@vitah.es",
      "Date: Tue, 3 Nov 2026 10:00:00 +0100",
      "Subject: Oferta estructura",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Adjuntamos la oferta: 76.000 € sin IVA.",
      "Un saludo, Begoña",
    ].join("\r\n");
    expect(emailText(bytes(eml))).toBe(
      [
        "De: Perfiles Norte <compras@perfilesnorte.es>",
        "Para: oficina@vitah.es",
        "Fecha: Tue, 3 Nov 2026 10:00:00 +0100",
        "Asunto: Oferta estructura",
        "",
        "Adjuntamos la oferta: 76.000 € sin IVA.\nUn saludo, Begoña",
      ].join("\n"),
    );
  });

  it("decodes encoded headers, quoted-printable and base64 parts, and names the attachments without reading them", () => {
    const eml = [
      "From: =?UTF-8?B?UGVyZmlsZXMgTm9ydGUgUy5MLg==?= <a@b.es>",
      "Subject: =?iso-8859-1?Q?Oferta_cap=EDtulo?= =?iso-8859-1?Q?_04?=",
      'Content-Type: multipart/mixed; boundary="outer"',
      "",
      "preamble",
      "--outer",
      'Content-Type: multipart/alternative; boundary="inner"',
      "",
      "--inner",
      "Content-Type: text/plain; charset=iso-8859-1",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "Importe: 76.000 =80 sin IVA. Cap=EDtulo 04, una l=EDnea muy larga que se=",
      " parte.",
      "--inner",
      "Content-Type: text/html; charset=utf-8",
      "",
      "<p>No se usa: hay texto plano</p>",
      "--inner--",
      "--outer",
      'Content-Type: application/pdf; name="oferta.pdf"',
      'Content-Disposition: attachment; filename="oferta.pdf"',
      "Content-Transfer-Encoding: base64",
      "",
      "JVBERi0xLjQ=",
      "--outer",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Disposition: attachment; filename*=utf-8''condiciones%20t%C3%A9cnicas.txt",
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from("No es el cuerpo").toString("base64"),
      "--outer--",
    ].join("\r\n");
    const text = emailText(latin1(eml))!;
    expect(text).toContain("De: Perfiles Norte S.L. <a@b.es>");
    expect(text).toContain("Asunto: Oferta capítulo 04");
    expect(text).toContain("Adjuntos: oferta.pdf, condiciones técnicas.txt");
    // iso-8859-1 is read as windows-1252, as mail clients do: its 0x80 is €.
    expect(text).toContain("Importe: 76.000 € sin IVA. Capítulo 04, una línea muy larga que se parte.");
    expect(text).not.toContain("No se usa");
    expect(text).not.toContain("No es el cuerpo");
    expect(text).not.toContain("JVBER");
  });

  it("reads an HTML-only body as text, and a forwarded message with its headers", () => {
    const eml = [
      "Subject: RV: Oferta",
      'Content-Type: multipart/mixed; boundary="b"',
      "",
      "--b",
      "Content-Type: text/html; charset=utf-8",
      "",
      "<html><head><style>p{color:red}</style></head><body><p>Buenos d&iacute;as,</p><p>ver abajo&nbsp;&amp; adjunto &#8364;</p></body></html>",
      "--b",
      "Content-Type: message/rfc822",
      "",
      "From: proveedor@example.com",
      "Subject: Oferta original",
      "",
      "Precio cerrado: 12.500 €",
      "--b--",
    ].join("\r\n");
    const text = emailText(bytes(eml))!;
    expect(text).toContain("Asunto: RV: Oferta");
    expect(text).toContain("— Mensaje reenviado —\nDe: proveedor@example.com\nAsunto: Oferta original");
    expect(text).toContain("Precio cerrado: 12.500 €");
    // Parts of a mixed message all count (only alternatives are one body twice): the HTML one too, as text.
    expect(text).toContain("Buenos días,\nver abajo & adjunto €");
    expect(text).not.toContain("color:red");
  });

  it("strips the tags of an HTML-only e-mail", () => {
    const eml = ["Subject: Oferta", "Content-Type: text/html; charset=utf-8", "", "<div>Total&nbsp;<b>9.000&#8364;</b></div><br>Gracias"].join("\n");
    expect(emailText(bytes(eml))).toBe("Asunto: Oferta\n\nTotal 9.000€\n\nGracias");
  });

  it("gives nothing for what has no headers and no text, and cuts a very long one", () => {
    expect(emailText(bytes(""))).toBeNull();
    const long = emailText(bytes(`Subject: x\n\n${"a".repeat(MAX_EMAIL_CHARS * 2)}`))!;
    expect(long.length).toBeLessThan(MAX_EMAIL_CHARS + 10);
    expect(long.endsWith("[…]")).toBe(true);
  });
});
