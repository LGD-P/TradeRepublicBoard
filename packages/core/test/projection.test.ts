import { describe, expect, it } from "vitest";

import { currentPlan, monthlyPace, projectCompound, scaleTo } from "../src/projection.js";
import type { Sources } from "../src/view.js";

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

describe("currentPlan", () => {
  const stats = (value: number) => ({ invested: value, value, gain: 0, gainPct: 0 });
  const etf = (isin: string, value: number, monthly: number[]) => ({ isin, name: `ETF ${isin}`, value, monthly });

  it("lists each ETF and extra source with its value and pace", () => {
    const sources: Sources = {
      regular: stats(300), roundup: stats(30), saveback: stats(0),
      monthly: [month(1, 10), month(2, 20), month(3, 1)],
      regularByEtf: [etf("A", 100, [10, 10, 0]), etf("B", 200, [40, 40, 50]), etf("SOLD", 0, [0, 0, 0])],
    };
    const plan = currentPlan(sources);
    expect(plan.map((l) => [l.key, l.start, l.monthly])).toEqual([["B", 200, 40], ["A", 100, 10], ["roundup", 30, 15]]);
    // the ETF lines add up to the regular pace
    expect(plan[0].monthly + plan[1].monthly).toBe(monthlyPace(sources.monthly, "regular"));
  });
});

describe("scaleTo", () => {
  it("keeps the proportions, or splits equally when starting from zero", () => {
    expect(scaleTo([60, 40], 250)).toEqual([150, 100]);
    expect(scaleTo([0, 0], 100)).toEqual([50, 50]);
    expect(scaleTo([], 100)).toEqual([]);
  });
});
