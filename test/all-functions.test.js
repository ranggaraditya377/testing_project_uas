import { describe, expect, it, vi } from "vitest";
import {
  AgeRestrictedError,
  CouponError,
  InsufficientStockError,
  InvalidBarcodeError,
  InvalidQuantityError,
  InventoryError,
  KioskError,
  PaymentError,
  UnknownProductError,
} from "../src/errors.js";
import {
  CATALOG,
  Product,
  ean13CheckDigit,
  getProduct,
  isValidBarcode,
  parseBarcode,
} from "../src/products.js";
import { Cart, CartLine } from "../src/cart.js";
import {
  applyCoupon,
  bogoDiscount,
  calculateTotals,
  computeTax,
  pointsEarned,
  redeem,
  roundDiv,
} from "../src/pricing.js";
import {
  CARD_DECLINE_THRESHOLD_CENTS,
  changeBreakdown,
  payCard,
  payCash,
  payment,
  splitPay,
  toCents,
} from "../src/payment.js";
import { StockLedger } from "../src/inventory.js";
import {
  formatMoney,
  paginate,
  renderReceipt,
  transactionId,
} from "../src/receipt.js";
import {
  makeIdempotencyKey,
  runCardCheckout,
  runCardRefund,
} from "../src/terminal.js";
import { CHIPS, CIDER, COFFEE, MILK, SANDWICH, SHOT } from "./fixtures.js";

describe("errors.js — KioskError hierarchy", () => {
  it("all custom error classes inherit from KioskError and Error", () => {
    const classes = [
      UnknownProductError,
      InvalidBarcodeError,
      InvalidQuantityError,
      AgeRestrictedError,
      CouponError,
      PaymentError,
      InsufficientStockError,
      InventoryError,
    ];
    for (const ErrClass of classes) {
      const err = new ErrClass("test");
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(KioskError);
    }
  });
});

describe("products.js — Product, barcode, and catalog", () => {
  it("Product instance is frozen and keeps default flags", () => {
    const p = new Product({ sku: "1234567890128", name: "Sample", priceCents: 100 });
    expect(Object.isFrozen(p)).toBe(true);
    expect(p.category).toBe("general");
    expect(p.taxExempt).toBe(false);
    expect(p.ageRestricted).toBe(false);
    expect(p.maxPerTxn).toBeNull();
  });

  it("ean13CheckDigit computes valid check digit for 12-digit prefix", () => {
    expect(ean13CheckDigit("590123412345")).toBe(7);
    expect(ean13CheckDigit("400638133393")).toBe(1);
    expect(() => ean13CheckDigit("abc")).toThrow(InvalidBarcodeError);
  });

  it("isValidBarcode, parseBarcode, and getProduct validate catalog items", () => {
    expect(isValidBarcode(COFFEE)).toBe(true);
    expect(isValidBarcode("5901234123450")).toBe(false);
    expect(parseBarcode(SANDWICH)).toBe(SANDWICH);
    expect(() => parseBarcode("invalid")).toThrow(InvalidBarcodeError);
    expect(getProduct(MILK).taxExempt).toBe(true);
    expect(CATALOG.has(COFFEE)).toBe(true);
    expect(() => getProduct("9999999999999")).toThrow(UnknownProductError);
  });
});

describe("cart.js — Cart & CartLine", () => {
  it("CartLine computes lineTotalCents and is immutable", () => {
    const product = getProduct(COFFEE);
    const line = new CartLine(product, 3);
    expect(line.lineTotalCents).toBe(1050);
    expect(Object.isFrozen(line)).toBe(true);
  });

  it("Cart add, verifyAge, remove, clear, itemCount, isEmpty, subtotalCents", () => {
    const cart = new Cart();
    expect(cart.isEmpty).toBe(true);
    expect(cart.itemCount).toBe(0);
    expect(cart.subtotalCents).toBe(0);

    cart.add(COFFEE, 2);
    cart.add(COFFEE, 1);
    expect(cart.isEmpty).toBe(false);
    expect(cart.itemCount).toBe(3);
    expect(cart.subtotalCents).toBe(1050);
    expect(cart.lines).toHaveLength(1);

    // Age-restricted item requires verifyAge first
    expect(() => cart.add(CIDER, 1)).toThrow(AgeRestrictedError);
    cart.verifyAge(CIDER);
    cart.add(CIDER, 1);
    expect(cart.itemCount).toBe(4);

    // Max per transaction limit
    expect(() => cart.add(SHOT, 5)).toThrow(InvalidQuantityError);

    // Invalid quantities
    expect(() => cart.add(COFFEE, 0)).toThrow(InvalidQuantityError);
    expect(() => cart.add(COFFEE, -1)).toThrow(InvalidQuantityError);
    expect(() => cart.add(COFFEE, 1.5)).toThrow(InvalidQuantityError);

    cart.remove(CIDER);
    expect(cart.itemCount).toBe(3);

    cart.clear();
    expect(cart.isEmpty).toBe(true);
    expect(cart.subtotalCents).toBe(0);
  });
});

describe("pricing.js — Promo/coupon expiration, BOGO, tax, loyalty, totals", () => {
  it("promo SUMMER dapat dipakai sebelum dan tepat pada tanggal expired, ditolak setelah expired", () => {
    const cart = new Cart();
    cart.add(COFFEE, 2); // 700 cents

    // Sebelum tanggal expired ("2026-08-31")
    expect(applyCoupon(cart, "SUMMER", "2026-08-01")).toBe(300);
    // Tepat pada tanggal expired ("2026-08-31") masih berlaku
    expect(applyCoupon(cart, "SUMMER", "2026-08-31")).toBe(300);
    // Setelah tanggal expired ("2026-09-01") ditolak
    expect(() => applyCoupon(cart, "SUMMER", "2026-09-01")).toThrow(CouponError);
  });

  it("promo EXPIRED1 selalu ditolak pada tanggal sekarang dan SAVE5 butuh minimal belanja", () => {
    const cart = new Cart();
    cart.add(COFFEE, 2); // 700 cents (< 2500)

    expect(() => applyCoupon(cart, "EXPIRED1", "2026-08-15")).toThrow(CouponError);
    expect(() => applyCoupon(cart, "SAVE5", "2026-08-15")).toThrow(CouponError);
    expect(() => applyCoupon(cart, "UNKNOWN", "2026-08-15")).toThrow(CouponError);

    cart.add(SANDWICH, 3); // +2625 -> subtotal 3325 (>= 2500)
    expect(applyCoupon(cart, "SAVE5", "2026-08-15")).toBe(500);
  });

  it("bogoDiscount, computeTax, pointsEarned, redeem, roundDiv, calculateTotals", () => {
    expect(roundDiv(5, 2)).toBe(3);
    expect(bogoDiscount(200, 3, 2, 1)).toBe(200);
    expect(bogoDiscount(200, 6, 2, 1)).toBe(400);
    expect(() => bogoDiscount(200, -1)).toThrow(RangeError);

    const cart = new Cart();
    cart.add(CHIPS, 2); // 398 taxable
    cart.add(MILK, 1);  // 425 tax-exempt
    expect(computeTax(cart)).toBe(roundDiv(398 * 825, 10000));

    expect(pointsEarned(1250)).toBe(125);
    expect(() => pointsEarned(-1)).toThrow(RangeError);
    expect(redeem(250)).toBe(250);
    expect(() => redeem(-5)).toThrow(RangeError);

    const totals = calculateTotals(cart, {
      coupons: ["WELCOME10"],
      today: "2026-08-15",
      loyaltyPoints: 50,
    });
    expect(totals.subtotal).toBe(823);
    expect(totals.total).toBe(totals.subtotal - totals.discount + totals.tax);
  });
});

describe("payment.js — toCents, payment, payCard, payCash, changeBreakdown, splitPay", () => {
  it("converts dollars to integer cents and rejects invalid inputs", () => {
    expect(toCents("12.34")).toBe(1234);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(() => toCents("")).toThrow(PaymentError);
    expect(() => toCents("1.234")).toThrow(PaymentError);
  });

  it("handles card, cash, change breakdown, and split payments", () => {
    const p = payment("cash", 500);
    expect(p).toEqual({ kind: "cash", amountCents: 500 });
    expect(() => payment("cash", 5.5)).toThrow(PaymentError);

    expect(payCard(1500)).toEqual({ kind: "card", amountCents: 1500 });
    expect(() => payCard(0)).toThrow(PaymentError);
    expect(() => payCard(CARD_DECLINE_THRESHOLD_CENTS + 1)).toThrow(PaymentError);

    expect(payCash(750, 1000)).toBe(250);
    expect(() => payCash(1000, 500)).toThrow(PaymentError);

    expect(changeBreakdown(2641)).toEqual({
      $20: 1,
      $5: 1,
      $1: 1,
      quarter: 1,
      dime: 1,
      nickel: 1,
      penny: 1,
    });
    expect(() => changeBreakdown(-1)).toThrow(PaymentError);

    const remaining = splitPay(1000, [payment("cash", 400), payment("card", 350)]);
    expect(remaining).toBe(250);
  });
});

describe("inventory.js — StockLedger", () => {
  it("tracks stockOf, setStock, reserve (including exact stock), release, restock, isLow", () => {
    const ledger = new StockLedger({ [COFFEE]: 5 });
    expect(ledger.stockOf(COFFEE)).toBe(5);
    expect(ledger.stockOf(SANDWICH)).toBe(0);

    expect(ledger.reserve(COFFEE, 5)).toBe(0);
    expect(ledger.isLow(COFFEE, 1)).toBe(true);
    expect(() => ledger.reserve(COFFEE, 1)).toThrow(InsufficientStockError);

    ledger.release(COFFEE, 2);
    expect(ledger.stockOf(COFFEE)).toBe(2);

    ledger.restock(COFFEE, 8);
    expect(ledger.stockOf(COFFEE)).toBe(10);
    expect(ledger.isLow(COFFEE, 5)).toBe(false);

    ledger.setStock(SANDWICH, 3);
    expect(ledger.stockOf(SANDWICH)).toBe(3);
    expect(() => ledger.setStock(SANDWICH, -1)).toThrow(InventoryError);
  });
});

describe("receipt.js — formatMoney, transactionId, paginate, renderReceipt", () => {
  it("formats money, generates txn id, paginates, and renders full receipt", () => {
    expect(formatMoney(1999)).toBe("$19.99");
    expect(transactionId(new Date(2026, 7, 15, 8, 5, 9))).toBe("TXN-20260815-080509");
    expect(paginate(["a", "b", "c"], 2)).toEqual([["a", "b"], ["c"]]);

    const lines = renderReceipt({
      store: "NODE-MART",
      txn: "TXN-20260815-080509",
      when: new Date(2026, 7, 15, 8, 5, 9),
      items: [{ name: "House Coffee 12oz", qty: 1, lineTotalCents: 350 }],
      subtotalCents: 350,
      discountCents: 35,
      taxCents: 26,
      totalCents: 341,
      tenderedCents: 500,
      changeCents: 159,
      earnedPoints: 34,
    });
    expect(lines[0]).toContain("NODE-MART");
    expect(lines.some((l) => l.includes("DISCOUNT"))).toBe(true);
    expect(lines).toContain("+34 loyalty points");
  });
});

describe("terminal.js — makeIdempotencyKey, runCardCheckout, runCardRefund", () => {
  it("generates unique idempotency keys and handles checkout & refund flows", async () => {
    const k1 = makeIdempotencyKey();
    const k2 = makeIdempotencyKey();
    expect(k1).not.toBe(k2);

    const terminal = {
      charge: vi.fn().mockResolvedValue({ status: "approved", authCode: "A123" }),
      refund: vi.fn().mockResolvedValue({ status: "approved", authCode: "R123" }),
    };
    const instant = async () => {};

    const checkout = await runCardCheckout({
      totalCents: 500,
      terminal,
      idempotencyKey: k1,
      sleep: instant,
    });
    expect(checkout).toEqual({ ok: true, authCode: "A123", attempts: 1 });

    const refund = await runCardRefund({
      authCode: "A123",
      amountCents: 500,
      terminal,
      sleep: instant,
    });
    expect(refund).toEqual({ ok: true, authCode: "R123", attempts: 1 });
  });
});
