import { describe, expect, it } from "vitest";
import type { Task } from "./api";
import { backupWarning, isStale, lastOkBackup, latestByGuest, nextRun } from "./backup";
import { relative } from "./format";

const NOW = 1_800_000_000;
const H = 3600;
const task = (endAgoH: number | undefined, status = "OK"): Task => ({
  upid: `u${endAgoH}${status}`,
  type: "vzdump",
  user: "root@pam",
  starttime: NOW - (endAgoH ?? 0) * H - 600,
  endtime: endAgoH == null ? undefined : NOW - endAgoH * H,
  status: endAgoH == null ? undefined : status,
});

describe("lastOkBackup", () => {
  it("성공한 것 중 가장 최근 (실행 중·실패 제외)", () => {
    expect(lastOkBackup([task(50), task(2, "job errors"), task(undefined), task(26)])?.endtime).toBe(NOW - 26 * H);
  });
  it("없으면 undefined", () => expect(lastOkBackup([task(1, "ERROR")])).toBeUndefined());
});

describe("isStale · backupWarning", () => {
  it("48시간까지는 괜찮음", () => {
    expect(isStale(NOW - 47 * H, NOW)).toBe(false);
    expect(backupWarning([task(47)], NOW)).toBeUndefined();
  });
  it("48시간이 지나면 경고 (일 단위)", () => {
    expect(isStale(NOW - 49 * H, NOW)).toBe(true);
    expect(backupWarning([task(9 * 24 + 3)], NOW)).toBe("마지막 성공 백업이 9일 전입니다");
  });
  it("최근이 실패여도 성공 기준으로 판단", () => {
    expect(backupWarning([task(1, "ERROR"), task(72)], NOW)).toBe("마지막 성공 백업이 3일 전입니다");
  });
  it("기록이 없으면 판단하지 않음", () => expect(backupWarning([], NOW)).toBeUndefined());
});

describe("nextRun · latestByGuest", () => {
  it("켜진 일정 중 가장 가까운 것", () => {
    expect(nextRun([{ id: "a", "next-run": NOW + 500 }, { id: "b", "next-run": NOW + 100, enabled: 0 }, { id: "c", "next-run": NOW + 300 }])).toBe(NOW + 300);
    expect(nextRun([])).toBeUndefined();
  });
  it("게스트별 최신 파일", () => {
    const m = latestByGuest([
      { volid: "a", vmid: 101, size: 1, ctime: 10 },
      { volid: "b", vmid: 101, size: 1, ctime: 30 },
      { volid: "c", vmid: 102, size: 1, ctime: 20 },
      { volid: "d", size: 1, ctime: 99 },
    ]);
    expect([...m.entries()]).toEqual([
      [101, 30],
      [102, 20],
    ]);
  });
});

describe("relative", () => {
  it("전·뒤", () => {
    expect(relative(NOW - 30, NOW)).toBe("방금");
    expect(relative(NOW - 5 * 60, NOW)).toBe("5분 전");
    expect(relative(NOW - 3 * H, NOW)).toBe("3시간 전");
    expect(relative(NOW - 9 * 24 * H, NOW)).toBe("9일 전");
    expect(relative(NOW + 2 * H, NOW)).toBe("2시간 뒤");
  });
});
