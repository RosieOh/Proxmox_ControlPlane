import { describe, expect, it } from "vitest";
import type { Resource } from "./api";
import { allocation, healthNotes, memSourceOf, memView } from "./data";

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

describe("allocation", () => {
  const node = { cpu: 0, memory: { used: 0, total: 62 * GB, free: 0 }, rootfs: { used: 0, total: 1 }, uptime: 1, pveversion: "", cpuinfo: { cpus: 16, model: "" }, loadavg: [] };
  const ssd = { storage: "local-lvm", type: "lvmthin", content: "images", active: 1, total: 900 * GB };
  const g = (cpu: number, mem: number, disk: number): Resource => ({ id: "x", type: "qemu", maxcpu: cpu, maxmem: mem * GB, maxdisk: disk * GB });

  it("합계와 서버 대비 비율", () => {
    const [c, m, d] = allocation([g(8, 32, 200), g(4, 16, 120), g(1, 1, 8)], node, ssd);
    expect(c).toMatchObject({ used: 13, cap: 16, level: "ok", text: "13 / 16스레드" });
    expect(m.text).toBe("49 GB / 62 GB");
    expect(m.level).toBe("ok");
    expect(d.text).toBe("328 GB / SSD 900 GB");
  });
  it("메모리를 서버보다 많이 나눠 주면 bad, 90% 이상은 warn", () => {
    expect(allocation([g(1, 64, 1)], node, ssd)[1].level).toBe("bad");
    expect(allocation([g(1, 57, 1)], node, ssd)[1].level).toBe("warn");
  });
  it("vCPU는 1.5배부터 warn (나눠 쓰기 허용)", () => {
    expect(allocation([g(20, 1, 1)], node, ssd)[0].level).toBe("ok");
    expect(allocation([g(24, 1, 1)], node, ssd)[0].level).toBe("warn");
    expect(allocation([g(48, 1, 1)], node, ssd)[0].level).toBe("bad");
  });
  it("서버 정보가 없으면 합계만", () => {
    expect(allocation([g(2, 4, 10)]).map((a) => a.text)).toEqual(["2", "4 GB", "10 GB"]);
  });
});

describe("healthNotes", () => {
  const guests = [vm(), vm({ id: "qemu/101", vmid: 101, name: "dev" }), vm({ id: "qemu/103", vmid: 103, status: "stopped" }), { id: "lxc/110", type: "lxc", vmid: 110, status: "running" } as Resource];
  it("게스트 안 메모리를 못 받는 실행 중 VM만", () => {
    const st = new Map([
      [102, { mem: 16 * GB }],
      [101, { ballooninfo: { total_mem: 31 * GB, free_mem: 25 * GB } }],
    ]);
    expect(healthNotes(guests, st)).toEqual(["102 메모리는 할당 기준으로만 보임 (메모리 풍선 꺼짐)"]);
  });
  it("아직 상태를 모르면 참고 없음", () => {
    expect(healthNotes(guests, new Map())).toEqual([]);
  });
});
