import { describe, expect, it } from "vitest";
import { InvalidBarcodeError, UnknownProductError } from "../../src/errors.js";
import {
  CATALOG,
  ean13CheckDigit,
  getProduct,
  isValidBarcode,
  parseBarcode,
} from "../../src/products.js";

describe("catalog invariants", () => {
  it("every catalog barcode is valid", () => {
    for (const sku of CATALOG.keys()) {
      expect(isValidBarcode(sku), `${sku} failed its own checksum`).toBe(true);
    }
  });

  it("corrupt one digit of each barcode and expect rejection", () => {
    for (const sku of CATALOG.keys()) {
      const badDigit = (Number(sku[0]) + 1) % 10;
      const corrupted = `${badDigit}${sku.slice(1)}`;
      expect(isValidBarcode(corrupted), `${corrupted} should be invalid`).toBe(false);
    }
  });

  it("getProduct returns the right fields for the coffee SKU", () => {
    const coffee = getProduct("5901234123457");
    expect(coffee).toMatchObject({
      sku: "5901234123457",
      name: "House Coffee 12oz",
      priceCents: 350,
      taxExempt: false,
      ageRestricted: false,
      maxPerTxn: null,
    });
  });

  it("getProduct throws UnknownProductError for a missing SKU", () => {
    expect(() => getProduct("0000000000000")).toThrow(UnknownProductError);
  });

  it.each([...CATALOG.keys()])("price of %s is a positive integer", (sku) => {
    expect(Number.isInteger(getProduct(sku).priceCents)).toBe(true);
    expect(getProduct(sku).priceCents).toBeGreaterThan(0);
  });

  it("parseBarcode echoes valid scans and throws InvalidBarcodeError", () => {
    expect(parseBarcode("5901234123457")).toBe("5901234123457");
    expect(() => parseBarcode("5901234123458")).toThrow(InvalidBarcodeError);
  });
});

describe("barcode edge cases", () => {
  it("a non-string never validates (numbers, null, arrays, NaN)", () => {
    for (const bad of [5901234123457, null, undefined, ["5901234123457"], NaN, {}]) {
      expect(isValidBarcode(bad)).toBe(false);
    }
  });

  it("ean13CheckDigit rejects malformed prefixes", () => {
    for (const bad of ["", "123", "1234567890123", "12345678901a", 123456789012, null]) {
      expect(() => ean13CheckDigit(bad)).toThrow(InvalidBarcodeError);
    }
  });
});
