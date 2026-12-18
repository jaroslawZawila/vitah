import { describe, expect, it } from "vitest";
import { nextPage } from "./next-page";

describe("nextPage", () => {
  it.each(["/dashboard", "/dashboard/projects/abc", "/dashboard/compras?etapa=pedido"])("goes on to %s", (next) => {
    expect(nextPage(next)).toBe(next);
  });

  it.each([undefined, "", ["/dashboard/a", "/dashboard/b"], "https://evil.example", "//evil.example", "/dashboardx", "/password"])(
    "goes to the portal's start for %j",
    (next) => {
      expect(nextPage(next)).toBe("/dashboard");
    },
  );
});
