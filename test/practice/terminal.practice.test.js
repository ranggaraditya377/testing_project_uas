import { afterEach, describe, expect, it, vi } from "vitest";
import { PaymentError } from "../../src/errors.js";
import {
  FlakyCardTerminal,
  runCardCheckout,
  runCardRefund,
} from "../../src/terminal.js";

const instant = async () => {};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("refund validation (write the fakes yourself)", () => {
  it("empty authCode throws PaymentError, refund never called", async () => {
    const terminal = { refund: vi.fn() };
    await expect(
      runCardRefund({ authCode: "", amountCents: 500, terminal, sleep: instant }),
    ).rejects.toThrow(PaymentError);
    expect(terminal.refund).not.toHaveBeenCalled();
  });

  it("non-integer / zero / negative amountCents are refused", async () => {
    const terminal = { refund: vi.fn() };
    for (const bad of [0, -100, 12.5, "500", null]) {
      await expect(
        runCardRefund({ authCode: "AUTH1", amountCents: bad, terminal, sleep: instant }),
      ).rejects.toThrow(PaymentError);
    }
    expect(terminal.refund).not.toHaveBeenCalled();
  });
});

describe("refund retry behavior", () => {
  it("timeout once then approved -> attempts 2, one backoff wait", async () => {
    const terminal = {
      refund: vi.fn()
        .mockRejectedValueOnce(new Error("TIMEOUT"))
        .mockResolvedValueOnce({ status: "approved", authCode: "REF1" }),
    };
    const sleep = vi.fn(instant);
    const res = await runCardRefund({
      authCode: "AUTH1",
      amountCents: 500,
      terminal,
      backoffMs: 100,
      sleep,
    });
    expect(res).toEqual({ ok: true, authCode: "REF1", attempts: 2 });
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(100);
  });

  it("declined refund does not retry", async () => {
    const terminal = {
      refund: vi.fn().mockResolvedValue({ status: "declined", reason: "ALREADY_REFUNDED" }),
    };
    const sleep = vi.fn(instant);
    const res = await runCardRefund({
      authCode: "AUTH1",
      amountCents: 500,
      terminal,
      retries: 3,
      sleep,
    });
    expect(res).toEqual({
      ok: false,
      reason: "declined",
      declineCode: "ALREADY_REFUNDED",
      attempts: 1,
    });
    expect(terminal.refund).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("3 retries exhausted -> unreachable with the LAST error message", async () => {
    const terminal = {
      refund: vi.fn()
        .mockRejectedValueOnce(new Error("TIMEOUT"))
        .mockRejectedValueOnce(new Error("NETWORK_DOWN"))
        .mockRejectedValueOnce(new Error("GATEWAY_503")),
    };
    const res = await runCardRefund({
      authCode: "AUTH1",
      amountCents: 500,
      terminal,
      retries: 3,
      sleep: instant,
    });
    expect(res).toEqual({
      ok: false,
      reason: "unreachable",
      attempts: 3,
      error: "GATEWAY_503",
    });
  });
});

describe("backoff schedule — it.each the retries", () => {
  it.each([
    [1, []],
    [2, [200]],
    [3, [200, 400]],
    [4, [200, 400, 800]],
  ])("retries=%i waits %j", async (retries, expected) => {
    const terminal = { charge: vi.fn().mockRejectedValue(new Error("TIMEOUT")) };
    const waits = [];
    await runCardCheckout({
      totalCents: 500,
      terminal,
      retries,
      backoffMs: 200,
      sleep: async (ms) => { waits.push(ms); },
    });
    expect(waits).toEqual(expected);
  });

  it("custom backoffMs scales the schedule", async () => {
    const terminal = { charge: vi.fn().mockRejectedValue(new Error("TIMEOUT")) };
    const waits = [];
    await runCardCheckout({
      totalCents: 500,
      terminal,
      retries: 3,
      backoffMs: 50,
      sleep: async (ms) => { waits.push(ms); },
    });
    expect(waits).toEqual([50, 100]);
  });
});

describe("terminal contract violations", () => {
  it("charge resolving undefined is reported as malformed, attempts 1", async () => {
    const terminal = { charge: vi.fn().mockResolvedValue(undefined) };
    const res = await runCardCheckout({ totalCents: 500, terminal, sleep: instant });
    expect(res).toEqual({ ok: false, reason: "malformed", attempts: 1 });
  });

  it("charge resolving { } (no status) is malformed", async () => {
    const terminal = { charge: vi.fn().mockResolvedValue({}) };
    const res = await runCardCheckout({ totalCents: 500, terminal, sleep: instant });
    expect(res).toEqual({ ok: false, reason: "malformed", attempts: 1 });
  });

  it("charge throwing a NON-Error value still counts as unreachable", async () => {
    const terminal = { charge: vi.fn().mockRejectedValue("raw string failure") };
    const res = await runCardCheckout({
      totalCents: 500,
      terminal,
      retries: 2,
      sleep: instant,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("unreachable");
    expect(res.attempts).toBe(2);
  });
});

describe("fake timers (the hard-mode version)", () => {
  it("drive REAL defaultSleep with vi.useFakeTimers()", async () => {
    vi.useFakeTimers();
    const terminal = {
      charge: vi.fn()
        .mockRejectedValueOnce(new Error("TIMEOUT"))
        .mockResolvedValueOnce({ status: "approved", authCode: "A1" }),
    };
    const promise = runCardCheckout({ totalCents: 500, terminal, backoffMs: 200 });
    await vi.advanceTimersByTimeAsync(200);
    const res = await promise;
    expect(res).toEqual({ ok: true, authCode: "A1", attempts: 2 });
  });
});

describe("spying instead of mocking", () => {
  it("spy on an object's charge, keep its behavior, assert it ran", async () => {
    const terminal = {
      async charge(amountCents) {
        return { status: "approved", authCode: `OK-${amountCents}` };
      },
    };
    const spy = vi.spyOn(terminal, "charge");
    const res = await runCardCheckout({ totalCents: 750, terminal, sleep: instant });
    expect(res).toEqual({ ok: true, authCode: "OK-750", attempts: 1 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(750, expect.objectContaining({ idempotencyKey: expect.any(String) }));
  });

  it("spy Math.random to force FlakyCardTerminal to approve, then RESTORE it", async () => {
    vi.useFakeTimers();
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    const terminal = new FlakyCardTerminal();
    const promise = runCardCheckout({ totalCents: 500, terminal });
    await vi.advanceTimersByTimeAsync(50);
    const res = await promise;
    expect(res.ok).toBe(true);
    expect(randomSpy).toHaveBeenCalled();
    randomSpy.mockRestore();
  });
});
