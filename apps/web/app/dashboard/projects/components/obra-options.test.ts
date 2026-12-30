import { describe, expect, it } from "vitest";
import { obraOptions } from "../../../../test/obra-picker-fixture";
import { obraMatcher } from "./obra-options";

const caviedes = obraOptions[0]!;
const matches = (query: string) => obraMatcher(query)(caviedes);

describe("obraMatcher", () => {
  it("matches every word typed in the code, the client or the address, without accents or case", () => {
    expect(matches("")).toBe(true);
    expect(matches("26-001")).toBe(true);
    expect(matches("pena")).toBe(true);
    expect(matches("VALDALIGA caviedes")).toBe(true);
    expect(matches("ruiz suances")).toBe(false);
  });
});
