import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

/** 메뉴 막대 감시가 보낸 알림 한 건 (Rust watch::EventRecord). */
export type EventRecord = { at: number; title: string; body: string };

const SEEN_KEY = "proxmox-dashboard.alerts.seen";

/** 알림 기록. 새 알림이 오면 바로 다시 읽습니다. */
export function useEvents() {
  const qc = useQueryClient();
  useEffect(() => {
    const un = listen<EventRecord>("watch-event", () => qc.invalidateQueries({ queryKey: ["events"] }));
    return () => void un.then((f) => f());
  }, [qc]);
  return useQuery({ queryKey: ["events"], queryFn: () => invoke<EventRecord[]>("load_events"), staleTime: Infinity });
}

export function useClearEvents() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => invoke<void>("clear_events"),
    onSuccess: () => qc.setQueryData(["events"], []),
  });
}

/** 마지막으로 본 시각 이후에 온 알림 수. */
export function unreadCount(events: EventRecord[] | undefined, seenAt: number): number {
  return (events ?? []).filter((e) => e.at > seenAt).length;
}

const readSeen = () => {
  try {
    return Number(localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
};

/** 안 읽은 수와 "다 읽음" 표시. 알림 창을 보고 있으면 계속 읽음으로 둡니다. */
export function useUnread(viewing: boolean) {
  const events = useEvents();
  const [seen, setSeen] = useState(readSeen);
  const latest = events.data?.[events.data.length - 1]?.at ?? 0;
  useEffect(() => {
    if (!viewing || latest <= seen) return;
    setSeen(latest);
    try {
      localStorage.setItem(SEEN_KEY, String(latest));
    } catch {
      /* 저장 못 해도 이번 실행 동안은 읽음 */
    }
  }, [viewing, latest, seen]);
  return unreadCount(events.data, seen);
}

/** 날짜별 묶음 (최근 날짜가 위). */
export function groupByDay(events: EventRecord[]): { day: string; items: EventRecord[] }[] {
  const out = new Map<string, EventRecord[]>();
  for (const e of [...events].sort((a, b) => b.at - a.at)) {
    const d = new Date(e.at * 1000);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    out.set(day, [...(out.get(day) ?? []), e]);
  }
  return [...out.entries()].map(([day, items]) => ({ day, items }));
}
