import { describe, expect, it } from "vitest";
import { Cart } from "../../src/cart.js";
import { calculateTotals, roundDiv } from "../../src/pricing.js";
import { COFFEE, MILK, SANDWICH, TODAY } from "../fixtures.js";

describe("stacked coupons", () => {
  it("two percent coupons add up", () => {
    const cart = new Cart();
    cart.add(COFFEE, 2); // 700 cents
    const t = calculateTotals(cart, { coupons: ["WELCOME10", "HALFOFF"], today: TODAY });
    // 10% of 700 = 70, 50% of 700 = 350 -> 420 discount
    expect(t.subtotal).toBe(700);
    expect(t.discount).toBe(420);
    expect(t.taxable).toBe(280);
    expect(t.tax).toBe(23);
    expect(t.total).toBe(303);
  });

  it("stacking cannot push discount past the subtotal", () => {
    const cart = new Cart();
    cart.add(COFFEE, 2);
    const t = calculateTotals(cart, {
      coupons: ["HALFOFF", "HALFOFF", "WELCOME10"],
      today: TODAY,
    });
    expect(t.discount).toBe(t.subtotal);
    expect(t.taxable).toBe(0);
    expect(t.tax).toBe(0);
    expect(t.total).toBe(0);
  });
});

describe("tax proration", () => {
  it("exempt line pays no tax", () => {
    const cart = new Cart();
    cart.add(MILK); // 425 cents, taxExempt: true
    const t = calculateTotals(cart, { today: TODAY });
    expect(t.taxable).toBe(0);
    expect(t.tax).toBe(0);
    expect(t.total).toBe(425);
  });

  it("worked example: 2 coffees + milk + WELCOME10 = 1064 total", () => {
    const cart = new Cart();
    cart.add(COFFEE, 2);
    cart.add(MILK);
    const t = calculateTotals(cart, { coupons: ["WELCOME10"], today: TODAY });
    expect(t.subtotal).toBe(1125);
    expect(t.discount).toBe(113);
    expect(t.taxable).toBe(630);
    expect(t.tax).toBe(52);
    expect(t.total).toBe(1064);
  });

  it("discount is prorated fairly across exempt and taxable lines", () => {
    const cart = new Cart();
    cart.add(COFFEE); // 350 taxable
    cart.add(MILK);   // 425 exempt -> subtotal 775
    const t = calculateTotals(cart, { coupons: ["WELCOME10"], today: TODAY });
    // discount = roundDiv(7750, 100) = 78
    // coffee share of discount = roundDiv(78 * 350, 775) = 35
    expect(t.discount).toBe(78);
    expect(t.taxable).toBe(315);
  });
});

describe("loyalty redemption", () => {
  it("points reduce the total", () => {
    const cart = new Cart();
    cart.add(COFFEE, 2); // 700
    const t = calculateTotals(cart, { loyaltyPoints: 200, today: TODAY });
    expect(t.discount).toBe(200);
    expect(t.taxable).toBe(500);
    expect(t.tax).toBe(41);
    expect(t.total).toBe(541);
  });

  it("points cannot exceed the cart", () => {
    const cart = new Cart();
    cart.add(COFFEE); // 350
    const t = calculateTotals(cart, { loyaltyPoints: 1000, today: TODAY });
    expect(t.discount).toBe(350);
    expect(t.taxable).toBe(0);
    expect(t.total).toBe(0);
  });
});

describe("custom tax rates", () => {
  it.each([
    [0, 0],
    [500, 88],
    [825, 144],
  ])("tax at %i bps on $17.50 is %i cents", (rateBps, expected) => {
    const cart = new Cart();
    cart.add(SANDWICH, 2);
    expect(calculateTotals(cart, { taxBps: rateBps, today: TODAY }).tax)
      .toBe(expected);
  });
});

describe("roundDiv edge cases", () => {
  it("dividing by zero throws", () => {
    expect(() => roundDiv(10, 0)).toThrow(TypeError);
  });

  it("0 numerator stays 0 for any denominator", () => {
    expect(roundDiv(0, 1)).toBe(0);
    expect(roundDiv(0, 7)).toBe(0);
    expect(roundDiv(0, -5)).toBe(0);
  });

  it("matches Math.floor((2a+b)/(2b)) alternative for positive inputs", () => {
    for (const [a, b] of [[1, 2], [3, 2], [5, 4], [7, 3], [10, 3]]) {
      expect(roundDiv(a, b)).toBe(Math.floor((2 * a + b) / (2 * b)));
    }
  });
});
