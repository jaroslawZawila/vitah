import { describe, expect, it } from "vitest";
import { orders } from "../../../../../../test/purchasing-fixture";
import { contractedCents, toCsv } from "./orders";

describe("Compras list rules", () => {
  it("counts only placed orders as contracted", () => {
    // 3.120 + 7.300 + 19.860: the pending and the cancelled one don't count.
    expect(contractedCents(orders)).toBe(312_000 + 730_000 + 1_986_000);
  });

  it("writes CSV cells quoted only when they need it", () => {
    expect(toCsv(["a", "b"], [["x;y", 'dijo "sí"'], ["z", 3]], (row) => row)).toBe('a;b\r\n"x;y";"dijo ""sí"""\r\nz;3');
    // Never run as a formula by the spreadsheet; numbers stay numbers.
    expect(toCsv(["a", "b"], [['=HYPERLINK("x")', -5]], (row) => row)).toBe('a;b\r\n"\'=HYPERLINK(""x"")";-5');
  });
});
