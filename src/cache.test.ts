import { beforeEach, describe, expect, it } from "vitest";
import { CACHE_MAX_AGE_MS, readCache, writeCache } from "./cache";

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  globalThis.localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

describe("cache", () => {
  it("쓴 값과 시각을 그대로 읽음", () => {
    writeCache("resources", [{ vmid: 101 }], 1000);
    expect(readCache("resources", 2000)).toEqual({ at: 1000, data: [{ vmid: 101 }] });
  });
  it("7일 넘은 값은 버림", () => {
    writeCache("resources", [1], 0);
    expect(readCache("resources", CACHE_MAX_AGE_MS + 1)).toBeUndefined();
  });
  it("깨진 값·없는 값은 undefined", () => {
    mem.set("proxmox-dashboard.cache.v1.x", "{broken");
    expect(readCache("x")).toBeUndefined();
    expect(readCache("none")).toBeUndefined();
  });
  it("저장소가 막혀 있어도 오류 없이", () => {
    globalThis.localStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(() => writeCache("a", 1)).not.toThrow();
    expect(readCache("a")).toBeUndefined();
  });
});
