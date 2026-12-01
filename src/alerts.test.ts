import { describe, expect, it } from "vitest";
import { groupByDay, unreadCount, type EventRecord } from "./alerts";

const ev = (at: number, title = "t"): EventRecord => ({ at, title, body: "" });

describe("unreadCount", () => {
  it("본 시각 이후 것만", () => expect(unreadCount([ev(10), ev(20), ev(30)], 20)).toBe(1));
  it("기록이 없으면 0", () => expect(unreadCount(undefined, 0)).toBe(0));
});

describe("groupByDay", () => {
  it("최근 날짜·최근 시각이 위", () => {
    const d1 = new Date(2026, 10, 30, 9).getTime() / 1000;
    const d2 = new Date(2026, 11, 1, 8).getTime() / 1000;
    const g = groupByDay([ev(d1, "a"), ev(d2, "b"), ev(d2 + 60, "c")]);
    expect(g.map((x) => x.day)).toEqual(["2026-12-01", "2026-11-30"]);
    expect(g[0].items.map((x) => x.title)).toEqual(["c", "b"]);
  });
});
