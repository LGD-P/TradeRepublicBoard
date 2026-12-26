import { describe, expect, it } from "vitest";

import { monthlyPace, projectCompound } from "../src/projection.js";

const month = (m: number, roundup: number) =>
  ({ year: 2025, month: m, regular: 50, roundup, saveback: 0, total: 50 + roundup });

describe("projectCompound", () => {
  it("grows a lump sum at the annual rate", () => {
    const p = projectCompound(1000, 0, 0.05, 2);
    expect(p.total).toBeCloseTo(1102.5, 6);           // 1000 x 1.05^2
    expect(p.paid).toBe(1000);
  });

  it("matches a month-by-month simulation and splits it exactly", () => {
    const rate = Math.pow(1.07, 1 / 12) - 1;
    let value = 200, simple = 0, paid = 200;
    for (let i = 0; i < 240; i++) {
      simple += paid * rate;
      value = value * (1 + rate) + 30;
      paid += 30;
    }
    const p = projectCompound(200, 30, 0.07, 20);
    expect(p.total).toBeCloseTo(value, 6);
    expect(p.paid).toBeCloseTo(paid, 6);
    expect(p.simpleInterest).toBeCloseTo(simple, 6);
    expect(p.paid + p.simpleInterest + p.compoundInterest).toBeCloseTo(p.total, 6);
  });

  it("earns nothing at 0%", () => {
    expect(projectCompound(100, 10, 0, 1)).toEqual({ paid: 220, simpleInterest: 0, compoundInterest: 0, total: 220 });
  });
});

describe("monthlyPace", () => {
  it("starts when the source starts and skips the unfinished last month", () => {
    expect(monthlyPace([month(1, 0), month(2, 10), month(3, 20), month(4, 1)], "roundup")).toBe(15);
  });
  it("keeps the only month there is, and handles an unused source", () => {
    expect(monthlyPace([month(1, 8)], "roundup")).toBe(8);
    expect(monthlyPace([month(1, 0)], "roundup")).toBe(0);
    expect(monthlyPace([], "roundup")).toBe(0);
  });
});
