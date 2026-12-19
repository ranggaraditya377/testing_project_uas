import { describe, expect, it } from "vitest";
import { formatMoney, paginate, renderReceipt, transactionId } from "../../src/receipt.js";

describe("formatMoney", () => {
  it.each([
    [100, "$1.00"],
    [0, "$0.00"],
    [-250, "-$2.50"],
    [123456, "$1,234.56"],
  ])("formatMoney(%i) === %s", (cents, expected) => {
    expect(formatMoney(cents)).toBe(expected);
  });

  it("formatMoney throws TypeError on floats and non-numbers", () => {
    for (const bad of [1.5, NaN, "100", null, undefined]) {
      expect(() => formatMoney(bad)).toThrow(TypeError);
    }
  });
});

describe("paginate", () => {
  it("empty input returns a single empty page", () => {
    expect(paginate([], 5)).toEqual([[]]);
  });

  it("exact multiple -> no trailing empty page", () => {
    expect(paginate([1, 2, 3, 4], 2)).toEqual([[1, 2], [3, 4]]);
  });

  it("partial last page", () => {
    expect(paginate([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it.each([0, -1, 1.5, "2", NaN])("invalid per_page %s throws", (bad) => {
    expect(() => paginate(["a"], bad)).toThrow(RangeError);
  });

  it("page size larger than input -> one page with everything", () => {
    expect(paginate([1, 2], 10)).toEqual([[1, 2]]);
  });

  it("pages concatenate back to the input", () => {
    const input = ["a", "b", "c", "d", "e", "f", "g"];
    expect(paginate(input, 3).flat()).toEqual(input);
  });
});

describe("transactionId", () => {
  it("deterministic from an explicit Date (worked example)", () => {
    const d = new Date(2026, 11, 25, 9, 30, 5);
    expect(transactionId(d)).toBe("TXN-20261225-093005");
  });

  it("month and day are zero-padded", () => {
    const d = new Date(2026, 0, 5, 1, 2, 3);
    expect(transactionId(d)).toBe("TXN-20260105-010203");
  });
});

describe("renderReceipt", () => {
  const baseOrder = {
    store: "NODE-MART",
    txn: "TXN-20260815-100500",
    when: new Date(2026, 7, 15, 10, 5, 0),
    items: [{ name: "House Coffee 12oz", qty: 2, lineTotalCents: 700 }],
    subtotalCents: 700,
    discountCents: 0,
    taxCents: 58,
    totalCents: 758,
    tenderedCents: 1000,
    changeCents: 242,
    earnedPoints: 0,
  };

  it("golden output for a fixed order", () => {
    const lines = renderReceipt(baseOrder);
    expect(lines).toEqual([
      "===============NODE-MART================",
      "TXN-20260815-100500",
      "2026-08-15 10:05",
      "----------------------------------------",
      "1. House Coffee 12oz x2            $7.00",
      "----------------------------------------",
      "SUBTOTAL                           $7.00",
      "TAX                                $0.58",
      "TOTAL                              $7.58",
      "TENDERED                          $10.00",
      "CHANGE                             $2.42",
      "===============Thank you!===============",
    ]);
  });

  it("discount line omitted when zero, present when positive", () => {
    const noDisc = renderReceipt(baseOrder);
    expect(noDisc.some((l) => l.startsWith("DISCOUNT"))).toBe(false);

    const withDisc = renderReceipt({ ...baseOrder, discountCents: 70 });
    expect(withDisc.some((l) => l.startsWith("DISCOUNT") && l.includes("-$0.70"))).toBe(true);
  });

  it("loyalty line omitted when zero points", () => {
    const noPts = renderReceipt(baseOrder);
    expect(noPts.some((l) => l.includes("loyalty points"))).toBe(false);

    const withPts = renderReceipt({ ...baseOrder, earnedPoints: 75 });
    expect(withPts).toContain("+75 loyalty points");
  });
});
