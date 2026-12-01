import { describe, expect, it } from "vitest";
import { forecastFull, forecastLevel, type StoragePoint } from "./forecast";

const GB = 1024 ** 3;
const DAY = 86400;
/** days일 동안 하루 perDay GB씩 느는 점들 (12시간 간격) */
const series = (days: number, startGB: number, perDayGB: number, totalGB = 1000): StoragePoint[] =>
  Array.from({ length: days * 2 + 1 }, (_, i) => ({ time: 1_700_000_000 + (i * DAY) / 2, used: (startGB + (perDayGB * i) / 2) * GB, total: totalGB * GB }));

describe("forecastFull", () => {
  it("하루 10GB씩 늘면 남은 공간 / 10GB", () => {
    const f = forecastFull(series(30, 500, 10));
    expect(f?.kind).toBe("full");
    if (f?.kind === "full") {
      expect(f.perDay / GB).toBeCloseTo(10, 5);
      expect(f.days).toBeCloseTo(20, 5); // 1000 - 800 = 200GB
    }
  });
  it("거의 안 늘면 steady", () => {
    expect(forecastFull(series(30, 500, 0.05))?.kind).toBe("steady");
    expect(forecastFull(series(30, 500, -3))?.kind).toBe("steady");
  });
  it("이미 가득", () => expect(forecastFull(series(10, 1000, 0))?.kind).toBe("full-now"));
  it("7일 미만이거나 값이 없으면 예측 안 함", () => {
    expect(forecastFull(series(5, 500, 10))).toBeUndefined();
    expect(forecastFull([{ time: 1 }, { time: 2 }, { time: 3 }])).toBeUndefined();
  });
  it("중간에 정리돼 줄어도 전체 추세로", () => {
    const pts = series(30, 500, 10);
    pts[30] = { ...pts[30], used: 400 * GB }; // 하루만 정리된 듯 떨어짐
    const f = forecastFull(pts);
    expect(f?.kind).toBe("full");
  });
});

describe("forecastLevel", () => {
  it("2주 안 bad, 두 달 안 warn", () => {
    expect(forecastLevel({ kind: "full", days: 10, perDay: 1 })).toBe("bad");
    expect(forecastLevel({ kind: "full", days: 40, perDay: 1 })).toBe("warn");
    expect(forecastLevel({ kind: "full", days: 200, perDay: 1 })).toBe("ok");
    expect(forecastLevel({ kind: "steady", perDay: 0 })).toBe("ok");
    expect(forecastLevel(undefined)).toBe("ok");
  });
});
