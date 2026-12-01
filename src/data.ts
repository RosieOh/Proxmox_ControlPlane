import { useQueries, useQuery } from "@tanstack/react-query";
import { pveGet, type Disk, type NodeStatus, type Resource, type RrdPoint, type StorageInfo, type Task, type VmStatus } from "./api";
import { backupWarning } from "./backup";
import { cached } from "./cache";
import { bytes, clock, ratio } from "./format";
import { diskWarnings } from "./disks";

export function useNodeStatus() {
  return useQuery({
    ...cached("node-status", () => pveGet<NodeStatus>("/nodes/{node}/status")),
    refetchInterval: 10_000,
  });
}

export function useResources() {
  return useQuery({
    ...cached("resources", () => pveGet<Resource[]>("/cluster/resources")),
    refetchInterval: 10_000,
  });
}

export function useStorage() {
  return useQuery({
    ...cached("storage", () => pveGet<StorageInfo[]>("/nodes/{node}/storage")),
    refetchInterval: 30_000,
  });
}

export function useNodeRrd(timeframe: "hour" | "day" = "hour") {
  return useQuery({
    queryKey: ["node-rrd", timeframe],
    queryFn: () => pveGet<RrdPoint[]>(`/nodes/{node}/rrddata?timeframe=${timeframe}&cf=AVERAGE`),
    refetchInterval: 60_000,
  });
}

/** 최근 백업 작업 (백업 창과 상태 판단이 같이 씀). */
export function useBackupTasks() {
  return useQuery({
    ...cached("backup-tasks", () => pveGet<Task[]>("/nodes/{node}/tasks?typefilter=vzdump&limit=30")),
    refetchInterval: 60_000,
  });
}

/** 물리 디스크와 SMART. 서버가 디스크를 직접 읽으므로 10분마다만 봅니다. */
export function useDisks() {
  return useQuery({
    ...cached("disks", () => pveGet<Disk[]>("/nodes/{node}/disks/list")),
    refetchInterval: 10 * 60_000,
    staleTime: 5 * 60_000,
  });
}

export function guestsOf(resources?: Resource[]) {
  return (resources ?? [])
    .filter((r) => (r.type === "qemu" || r.type === "lxc") && !r.template)
    .sort((a, b) => (a.vmid ?? 0) - (b.vmid ?? 0));
}

/**
 * VM 메모리 사용량을 어디서 셌는지.
 * - guest: 풍선 드라이버가 게스트 안 사용량을 알려 줌 → mem이 실제 사용량
 * - host: 풍선 장치가 꺼져 있거나 드라이버가 응답하지 않음 → Proxmox가 호스트에 잡힌 양(대개 할당 전체)을 mem으로 돌려줌
 * 컨테이너(LXC)와 꺼진 VM은 따질 필요가 없어 guest로 봅니다. 아직 모르면 undefined.
 */
export type MemSource = "guest" | "host";

export function memSourceOf(s?: VmStatus): MemSource | undefined {
  if (!s) return undefined;
  const b = s.ballooninfo;
  return b?.total_mem && b.free_mem != null ? "guest" : "host";
}

const vmStatusQuery = (vmid?: number) => ({
  // 연결이 끊겨도 메모리 출처(풍선 여부)를 알 수 있게 저장해 둡니다.
  ...cached(`vm-status.${vmid}`, () => pveGet<VmStatus>(`/nodes/{node}/qemu/${vmid}/status/current`)),
  refetchInterval: 30_000,
  staleTime: 20_000,
});

const isRunningVm = (g: Resource) => g.type === "qemu" && g.status === "running";

export function useMemSource(g: Resource): MemSource | undefined {
  const vm = isRunningVm(g);
  const q = useQuery({ ...vmStatusQuery(g.vmid), enabled: vm });
  return vm ? memSourceOf(q.data) : "guest";
}

/**
 * 참고: 문제는 아니지만 알아 둘 것 (고리 색은 바꾸지 않음).
 * 지금은 메모리를 게스트 안에서 받지 못해 할당 기준으로만 보이는 VM.
 */
export function healthNotes(guests: Resource[], statuses: Map<number, VmStatus | undefined>): string[] {
  return guests
    .filter((g) => isRunningVm(g) && memSourceOf(statuses.get(g.vmid!)) === "host")
    .map((g) => `${[g.vmid, g.name].filter(Boolean).join(" ")} 메모리는 할당 기준으로만 보임 (메모리 풍선 꺼짐)`);
}

export const HOST_MEM_NOTE = "게스트 안 사용량을 받지 못해 할당량만 표시합니다 (메모리 풍선 꺼짐 또는 드라이버 없음).";

/** 카드·표에 쓸 메모리 표시. host 출처면 사용률 대신 할당량만 보여 줍니다. */
export function memView(g: Resource, source?: MemSource): { fraction?: number; text: string; byHost: boolean } {
  const total = bytes(g.maxmem, 0);
  if (g.status !== "running") return { text: total, byHost: false };
  if (source === "host") return { text: `할당 ${total}`, byHost: true };
  const f = ratio(g.mem, g.maxmem);
  return { fraction: f == null ? undefined : Math.min(1, f), text: `${bytes(g.mem)} / ${total}`, byHost: false };
}

export type AllocLevel = "ok" | "warn" | "bad";
export type AllocItem = { label: string; used: number; cap?: number; fraction?: number; level: AllocLevel; text: string };

const levelOf = (f: number | undefined, warn: number, bad: number): AllocLevel => (f == null ? "ok" : f >= bad ? "bad" : f >= warn ? "warn" : "ok");

/**
 * 가상환경에 나눠 준 자원 합계와 서버 대비 비율.
 * 기준(시스템 현황 '자원 할당'과 같음): vCPU 1.5배·3배, 메모리 90%·100%, 디스크(thin) 1.5배·3배.
 */
export function allocation(guests: Resource[], node?: NodeStatus, ssd?: StorageInfo): AllocItem[] {
  const sum = (k: "maxcpu" | "maxmem" | "maxdisk") => guests.reduce((s, g) => s + (g[k] ?? 0), 0);
  const cpu = sum("maxcpu");
  const mem = sum("maxmem");
  const disk = sum("maxdisk");
  const cpus = node?.cpuinfo.cpus;
  const fc = ratio(cpu, cpus);
  const fm = ratio(mem, node?.memory.total);
  const fd = ratio(disk, ssd?.total);
  return [
    { label: "vCPU", used: cpu, cap: cpus, fraction: fc, level: levelOf(fc, 1.5, 3), text: cpus ? `${cpu} / ${cpus}스레드` : `${cpu}` },
    { label: "메모리", used: mem, cap: node?.memory.total, fraction: fm, level: levelOf(fm, 0.9, 1), text: node ? `${bytes(mem, 0)} / ${bytes(node.memory.total, 0)}` : bytes(mem, 0) },
    { label: "디스크", used: disk, cap: ssd?.total, fraction: fd, level: levelOf(fd, 1.5, 3), text: ssd ? `${bytes(disk, 0)} / SSD ${bytes(ssd.total, 0)}` : bytes(disk, 0) },
  ];
}

export function nodeChart(points?: RrdPoint[]) {
  return (points ?? [])
    .filter((p) => p.cpu != null)
    .map((p) => ({
      time: p.time,
      cpu: p.cpu,
      mem: ratio(p.memused ?? p.mem, p.memtotal ?? p.maxmem),
      netin: p.netin,
      netout: p.netout,
    }));
}

export const STORAGE_LABEL: Record<string, string> = {
  "local-lvm": "SSD · VM 디스크",
  local: "SSD · 시스템",
  hdd: "HDD · 백업·데이터",
};

/** 서버 전체 상태를 한 단계로 요약합니다. 구체 색과 개요 문장에 씁니다. */
export function useHealth(ready: boolean) {
  const node = useNodeStatus();
  const res = useResources();
  const storage = useStorage();
  const backups = useBackupTasks();
  const disks = useDisks();

  const vms = guestsOf(res.data).filter(isRunningVm);
  const vmStatus = useQueries({ queries: vms.map((g) => vmStatusQuery(g.vmid)) });

  const messages: string[] = [];
  const notes: string[] = [];
  if (!ready) return { state: "down" as const, headline: "서버 연결 설정이 필요합니다", messages, notes };
  // 연결이 끊겼어도 저장해 둔 값이 있으면 언제 값인지 알려 줍니다.
  const lastSeen = node.error && node.data ? node.dataUpdatedAt : undefined;
  if (node.error)
    return {
      state: "down" as const,
      headline: lastSeen ? `서버에 연결할 수 없습니다 · ${clock(lastSeen / 1000)} 값 표시 중` : "서버에 연결할 수 없습니다",
      messages: [String(node.error)],
      notes,
      lastSeen,
    };
  if (!node.data || !res.data) return { state: "loading" as const, headline: "서버 상태를 확인하는 중", messages, notes };
  notes.push(...healthNotes(vms, new Map(vms.map((g, i) => [g.vmid!, vmStatus[i]?.data]))));

  const guests = guestsOf(res.data);
  const stopped = guests.filter((g) => g.status !== "running");
  const allocMem = guests.reduce((s, g) => s + (g.maxmem ?? 0), 0);
  if (allocMem > node.data.memory.total) messages.push("VM에 나눠 준 메모리가 서버 메모리를 넘었습니다");
  for (const s of storage.data ?? []) {
    const f = ratio(s.used, s.total);
    if (s.active && f != null && f >= 0.8) messages.push(`${s.storage} 사용률 ${Math.round(f * 100)}%`);
  }
  if ((ratio(node.data.memory.used, node.data.memory.total) ?? 0) >= 0.9) messages.push("서버 메모리 사용률이 90%를 넘었습니다");
  const backup = backupWarning(backups.data);
  if (backup) messages.push(backup);
  messages.push(...diskWarnings(disks.data));
  if (stopped.length) messages.push(`꺼진 가상환경: ${stopped.map((g) => `${g.vmid} ${g.name}`).join(", ")}`);

  const running = guests.length - stopped.length;
  return messages.length
    ? { state: "warn" as const, headline: `확인할 것이 ${messages.length}개 있습니다`, messages, notes }
    : { state: "ok" as const, headline: `가상환경 ${running}개가 모두 정상입니다`, messages, notes };
}
