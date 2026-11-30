import { useQuery } from "@tanstack/react-query";
import { pveGet, type NodeStatus, type Resource, type RrdPoint, type StorageInfo } from "./api";
import { ratio } from "./format";

export function useNodeStatus() {
  return useQuery({
    queryKey: ["node-status"],
    queryFn: () => pveGet<NodeStatus>("/nodes/{node}/status"),
    refetchInterval: 10_000,
  });
}

export function useResources() {
  return useQuery({
    queryKey: ["resources"],
    queryFn: () => pveGet<Resource[]>("/cluster/resources"),
    refetchInterval: 10_000,
  });
}

export function useStorage() {
  return useQuery({
    queryKey: ["storage"],
    queryFn: () => pveGet<StorageInfo[]>("/nodes/{node}/storage"),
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

export function guestsOf(resources?: Resource[]) {
  return (resources ?? [])
    .filter((r) => (r.type === "qemu" || r.type === "lxc") && !r.template)
    .sort((a, b) => (a.vmid ?? 0) - (b.vmid ?? 0));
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

  const messages: string[] = [];
  if (!ready) return { state: "down" as const, headline: "서버 연결 설정이 필요합니다", messages };
  if (node.error) return { state: "down" as const, headline: "서버에 연결할 수 없습니다", messages: [String(node.error)] };
  if (!node.data || !res.data) return { state: "loading" as const, headline: "서버 상태를 확인하는 중", messages };

  const guests = guestsOf(res.data);
  const stopped = guests.filter((g) => g.status !== "running");
  const allocMem = guests.reduce((s, g) => s + (g.maxmem ?? 0), 0);
  if (allocMem > node.data.memory.total) messages.push("VM에 나눠 준 메모리가 서버 메모리를 넘었습니다");
  for (const s of storage.data ?? []) {
    const f = ratio(s.used, s.total);
    if (s.active && f != null && f >= 0.8) messages.push(`${s.storage} 사용률 ${Math.round(f * 100)}%`);
  }
  if ((ratio(node.data.memory.used, node.data.memory.total) ?? 0) >= 0.9) messages.push("서버 메모리 사용률이 90%를 넘었습니다");
  if (stopped.length) messages.push(`꺼진 가상환경: ${stopped.map((g) => `${g.vmid} ${g.name}`).join(", ")}`);

  const running = guests.length - stopped.length;
  return messages.length
    ? { state: "warn" as const, headline: `확인할 것이 ${messages.length}개 있습니다`, messages }
    : { state: "ok" as const, headline: `가상환경 ${running}개가 모두 정상입니다`, messages };
}
