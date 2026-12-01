import { describe, expect, it } from "vitest";
import type { Resource } from "./api";
import { memSourceOf, memView } from "./data";

const GB = 1024 ** 3;
const vm = (over: Partial<Resource> = {}): Resource => ({
  id: "qemu/102",
  type: "qemu",
  vmid: 102,
  status: "running",
  mem: 16.1 * GB,
  maxmem: 16 * GB,
  ...over,
});

describe("memSourceOf", () => {
  it("풍선 드라이버가 여유 메모리를 알려 주면 게스트 기준", () => {
    expect(memSourceOf({ ballooninfo: { total_mem: 31 * GB, free_mem: 25 * GB } })).toBe("guest");
    expect(memSourceOf({ ballooninfo: { total_mem: 31 * GB, free_mem: 0 } })).toBe("guest");
  });
  it("풍선 정보가 없거나 드라이버가 응답하지 않으면 호스트 기준", () => {
    expect(memSourceOf({ mem: 16 * GB })).toBe("host");
    expect(memSourceOf({ ballooninfo: { actual: 16 * GB, max_mem: 16 * GB } })).toBe("host");
  });
  it("아직 모르면 undefined", () => {
    expect(memSourceOf(undefined)).toBeUndefined();
  });
});

describe("memView", () => {
  it("호스트 기준이면 사용률 없이 할당량만", () => {
    expect(memView(vm(), "host")).toEqual({ text: "할당 16 GB", byHost: true });
  });
  it("게스트 기준이면 사용량 / 할당량", () => {
    const v = memView(vm({ mem: 6 * GB }), "guest");
    expect(v.text).toBe("6.0 GB / 16 GB");
    expect(v.fraction).toBeCloseTo(0.375);
  });
  it("할당보다 많이 잡혀도 막대는 100%까지만", () => {
    expect(memView(vm(), undefined).fraction).toBe(1);
  });
  it("꺼진 VM은 할당량만, 막대 없음", () => {
    expect(memView(vm({ status: "stopped" }), "host")).toEqual({ text: "16 GB", byHost: false });
  });
});
