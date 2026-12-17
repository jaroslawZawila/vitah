import { describe, expect, it } from "vitest";
import { legalLinks } from "./legal-links";

describe("legalLinks", () => {
  it("takes https addresses as given, trimmed", () => {
    expect(
      legalLinks({ LEGAL_NOTICE_URL: " https://vitah.es/aviso-legal ", PRIVACY_POLICY_URL: "https://vitah.es/privacidad" }),
    ).toEqual({ legalNotice: "https://vitah.es/aviso-legal", privacy: "https://vitah.es/privacidad" });
  });

  it.each([undefined, "", "  ", "http://vitah.es/privacidad", "javascript:alert(1)", "vitah.es/privacidad"])(
    "leaves out %j",
    (value) => {
      expect(legalLinks({ LEGAL_NOTICE_URL: value, PRIVACY_POLICY_URL: value })).toEqual({ legalNotice: null, privacy: null });
    },
  );
});
