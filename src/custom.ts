import { invoke } from "@tauri-apps/api/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SITE } from "./site";

/**
 * 내 항목: 사용자가 직접 추가하는 바로가기·포트 점검·메모.
 * 서버와 무관하게 Mac의 앱 설정 폴더(custom.json)에 저장됩니다.
 */
export type CustomItem = {
  id: string;
  name: string;
  group?: string;
  /** 브라우저로 열 주소 (http/https만) */
  url?: string;
  /** 살아 있는지 점검할 주소 host:port */
  check?: string;
  /** 연결된 게스트 VMID */
  guest?: number;
  note?: string;
  /** 개요 화면에 표시 */
  pinned?: boolean;
  color?: string;
};

export const COLORS = ["#ff9650", "#f2d15c", "#7ee0b5", "#9ec5ff", "#ff6b6b", "#a1a1a6"];

export function useCustomItems() {
  return useQuery({
    queryKey: ["custom"],
    queryFn: () => invoke<CustomItem[]>("load_custom"),
    staleTime: Infinity,
  });
}

export function useSaveCustom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (items: CustomItem[]) => invoke<void>("save_custom", { items }),
    onMutate: (items) => qc.setQueryData(["custom"], items),
    onError: () => qc.invalidateQueries({ queryKey: ["custom"] }),
  });
}

export function parseHostPort(s?: string): { host: string; port: number } | null {
  if (!s) return null;
  const m = s.trim().match(/^\[?([^\]\s]+?)\]?:(\d{1,5})$/);
  if (!m) return null;
  const port = Number(m[2]);
  return port > 0 && port < 65536 ? { host: m[1], port } : null;
}

/** URL에서 점검할 host:port를 뽑습니다 (점검 주소를 비워 둔 경우). */
export function checkTarget(item: CustomItem): { host: string; port: number } | null {
  const explicit = parseHostPort(item.check);
  if (explicit) return explicit;
  if (!item.url) return null;
  try {
    const u = new URL(item.url);
    const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : u.protocol === "http:" ? 80 : 0;
    return port ? { host: u.hostname, port } : null;
  } catch {
    return null;
  }
}

export function useCheck(item: CustomItem) {
  const target = checkTarget(item);
  return useQuery({
    queryKey: ["check", target?.host, target?.port],
    queryFn: () => invoke<number>("check_tcp", { host: target!.host, port: target!.port }),
    enabled: !!target,
    refetchInterval: 30_000,
    retry: false,
  });
}

export function isSafeUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function newId() {
  return Math.random().toString(36).slice(2, 10);
}

/** "예시 추가" 버튼으로 넣는 항목. 서버별 값은 site.local.ts에 둡니다. */
export const EXAMPLES: Omit<CustomItem, "id">[] = SITE.examples;
