import { describe, expect, it } from "vitest";
import { coveredByWindow, overlaps, type Win } from "./wm";

const widget = { x: 1000, y: 18, w: 268, h: 180 };
const win = (over: Partial<Win>): Win => ({ id: "guests", x: 0, y: 0, w: 400, h: 300, z: 1, min: false, max: false, ...over });

describe("overlaps", () => {
  it("겹치면 true", () => expect(overlaps(widget, { x: 900, y: 40, w: 200, h: 200 })).toBe(true));
  it("떨어져 있으면 false", () => expect(overlaps(widget, { x: 100, y: 40, w: 400, h: 400 })).toBe(false));
  it("가장자리만 살짝(8px 이하) 닿으면 false", () => expect(overlaps(widget, { x: 700, y: 40, w: 305, h: 300 })).toBe(false));
});

describe("coveredByWindow", () => {
  it("창이 위젯 자리에 있으면 가림", () => expect(coveredByWindow(widget, [win({ x: 170, y: 10, w: 1000, h: 580 })])).toBe(true));
  it("최소화한 창은 무시", () => expect(coveredByWindow(widget, [win({ x: 900, y: 0, min: true })])).toBe(false));
  it("최대화한 창은 위치와 상관없이 가림", () => expect(coveredByWindow(widget, [win({ max: true })])).toBe(true));
  it("창이 없으면 안 가림", () => expect(coveredByWindow(widget, [])).toBe(false));
});
