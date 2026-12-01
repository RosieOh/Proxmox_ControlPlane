import { useCallback, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";

/** Friday의 창 관리자(windows store)를 React 훅으로 옮긴 것. */
export type AppId = "overview" | "guests" | "storage" | "images" | "backups" | "custom" | "alerts";

export const APP_META: Record<AppId, { title: string; w: number; h: number }> = {
  overview: { title: "시스템 현황", w: 1080, h: 740 },
  guests: { title: "가상환경", w: 1000, h: 680 },
  storage: { title: "스토리지", w: 760, h: 560 },
  images: { title: "이미지", w: 920, h: 640 },
  backups: { title: "백업", w: 860, h: 620 },
  custom: { title: "내 항목", w: 880, h: 620 },
  alerts: { title: "알림 기록", w: 620, h: 620 },
};

export type Win = { id: AppId; x: number; y: number; w: number; h: number; z: number; min: boolean; max: boolean };
type Saved = Partial<Record<AppId, { x: number; y: number; w: number; h: number }>>;

// v2: 메뉴바+독 배치로 바뀌어 이전 창 위치는 버립니다.
const KEY = "proxmox-dashboard.windows.v2";
const ICON_RAIL = 20;
export const MENUBAR_H = 34;
export const DOCK_H = 88;

const load = (): Saved => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
};

export type Rect = { x: number; y: number; w: number; h: number };

/** 두 사각형이 margin 이상 겹치는지 (바탕화면 좌표). */
export function overlaps(a: Rect, b: Rect, margin = 8): boolean {
  return a.x + margin < b.x + b.w && b.x + margin < a.x + a.w && a.y + margin < b.y + b.h && b.y + margin < a.y + a.h;
}

/** 보이는 창 중 하나라도 rect를 가리는지. 최대화한 창은 바탕화면 전체를 가립니다. */
export function coveredByWindow(rect: Rect, wins: Win[]): boolean {
  return wins.some((w) => !w.min && (w.max || overlaps(rect, w)));
}

export function desktopSize() {
  return { w: innerWidth, h: innerHeight - MENUBAR_H - DOCK_H };
}

export function useWindows() {
  const [wins, setWins] = useState<Win[]>([]);
  const [active, setActive] = useState<AppId | null>(null);
  const z = useRef(10);
  const saved = useRef<Saved>(load());

  const focus = useCallback((id: AppId) => {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, z: ++z.current } : w)));
    setActive(id);
  }, []);

  const open = useCallback((id: AppId) => {
    setWins((ws) => {
      const existing = ws.find((w) => w.id === id);
      if (existing) return ws.map((w) => (w.id === id ? { ...w, min: false, z: ++z.current } : w));
      const meta = APP_META[id];
      const area = desktopSize();
      const s = saved.current[id];
      const n = ws.length;
      const w = Math.min(s?.w ?? meta.w, area.w - ICON_RAIL - 20);
      const h = Math.min(s?.h ?? meta.h, area.h - 20);
      const x = s ? Math.min(s.x, area.w - 120) : Math.max(ICON_RAIL, (area.w - w) / 2 + 30 + (n % 4) * 26);
      const y = s ? Math.min(s.y, area.h - 60) : Math.max(10, (area.h - h) / 2 - 10 + (n % 4) * 26);
      return [...ws, { id, x, y, w, h, z: ++z.current, min: false, max: false }];
    });
    setActive(id);
  }, []);

  const close = useCallback((id: AppId) => {
    setWins((ws) => ws.filter((w) => w.id !== id));
    setActive((a) => (a === id ? null : a));
  }, []);

  const minimize = useCallback((id: AppId) => {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, min: true } : w)));
    setActive((a) => (a === id ? null : a));
  }, []);

  const toggleMax = useCallback((id: AppId) => {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, max: !w.max } : w)));
  }, []);

  const setRect = useCallback((id: AppId, r: Partial<Pick<Win, "x" | "y" | "w" | "h">>) => {
    setWins((ws) => ws.map((w) => (w.id === id ? { ...w, ...r } : w)));
  }, []);

  const persist = useCallback((win: Win) => {
    if (win.max) return;
    saved.current[win.id] = { x: win.x, y: win.y, w: win.w, h: win.h };
    try {
      localStorage.setItem(KEY, JSON.stringify(saved.current));
    } catch {
      /* 저장할 수 없는 환경은 무시 */
    }
  }, []);

  const toggleFromTask = useCallback(
    (id: AppId) => {
      const w = wins.find((x) => x.id === id);
      if (!w) return;
      if (active === id && !w.min) minimize(id);
      else open(id);
    },
    [wins, active, minimize, open],
  );

  return { wins, active, open, focus, close, minimize, toggleMax, setRect, persist, toggleFromTask };
}

export type WM = ReturnType<typeof useWindows>;

const Svg = ({ d }: { d: ReactNode }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.5}>
    {d}
  </svg>
);

export function AppWindow({ win, wm, dot, children }: { win: Win; wm: WM; dot?: string; children: ReactNode }) {
  const blurred = wm.active !== win.id;
  const latest = useRef(win);
  latest.current = win;

  const drag = (e: RPointerEvent<HTMLElement>, mode: "move" | "resize") => {
    if ((e.target as HTMLElement).closest(".wbtn") || win.max) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX;
    const sy = e.clientY;
    const r = { ...win };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      const a = desktopSize();
      if (mode === "move")
        wm.setRect(r.id, { x: Math.max(-r.w + 120, Math.min(a.w - 120, r.x + dx)), y: Math.max(0, Math.min(a.h - 40, r.y + dy)) });
      else wm.setRect(r.id, { w: Math.max(420, r.w + dx), h: Math.max(260, r.h + dy) });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      wm.persist(latest.current);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };

  return (
    <section
      className={`win ${blurred ? "blur" : ""} ${win.max ? "max" : ""}`}
      style={{ left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z, display: win.min ? "none" : undefined }}
      role="dialog"
      aria-label={APP_META[win.id].title}
      onPointerDown={() => wm.active !== win.id && wm.focus(win.id)}
    >
      <header className="titlebar" onPointerDown={(e) => drag(e, "move")} onDoubleClick={() => wm.toggleMax(win.id)}>
        <span className="wdot" style={dot ? { background: dot } : undefined} />
        <span className="wtitle">{APP_META[win.id].title}</span>
        <button className="wbtn" aria-label="최소화" onClick={() => wm.minimize(win.id)}>
          <Svg d={<path d="M2 9h8" />} />
        </button>
        <button className="wbtn" aria-label="최대화" onClick={() => wm.toggleMax(win.id)}>
          <Svg d={<rect x="2" y="2" width="8" height="8" />} />
        </button>
        <button className="wbtn" aria-label="닫기" onClick={() => wm.close(win.id)}>
          <Svg d={<path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />} />
        </button>
      </header>
      <div className="wbody">{children}</div>
      <div className="grip" onPointerDown={(e) => drag(e, "resize")} />
    </section>
  );
}
