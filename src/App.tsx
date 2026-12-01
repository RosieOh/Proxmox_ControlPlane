import { QueryClient, QueryClientProvider, useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { setupStatus, type SetupStatus } from "./api";
import { useUnread } from "./alerts";
import { useCustomItems } from "./custom";
import { guestsOf, useHealth, useNodeStatus, useResources, useStorage } from "./data";
import { bytes, clock, pct, ratio } from "./format";
import { Icon } from "./icons";
import { assemble, MiniOrb, ORB_RGB, OrbWallpaper, satPos, setOrbState, setSatellites, type OrbState } from "./Orb";
import { Palette } from "./Palette";
import { APP_META, AppWindow, coveredByWindow, desktopSize, MENUBAR_H, useWindows, type AppId, type Win } from "./wm";
import "./App.css";

// 창 화면은 열 때 불러옵니다 (그래프 라이브러리가 첫 번들에 들어가지 않게).
const Backups = lazy(() => import("./pages/Backups").then((m) => ({ default: m.Backups })));
const CustomPage = lazy(() => import("./pages/Custom").then((m) => ({ default: m.CustomPage })));
const Guests = lazy(() => import("./pages/Guests").then((m) => ({ default: m.Guests })));
const ImagesPage = lazy(() => import("./pages/Images").then((m) => ({ default: m.ImagesPage })));
const Overview = lazy(() => import("./pages/Overview").then((m) => ({ default: m.Overview })));
const AlertsPage = lazy(() => import("./pages/Alerts").then((m) => ({ default: m.AlertsPage })));
const StoragePage = lazy(() => import("./pages/Storage").then((m) => ({ default: m.StoragePage })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 5_000 },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Root />
    </QueryClientProvider>
  );
}

type OrbTarget = { x: number; y: number; r: number; alpha: number };
const splashOrb = (): OrbTarget => ({ x: innerWidth / 2, y: innerHeight * 0.42, r: Math.min(innerWidth, innerHeight) * 0.2, alpha: 1 });
const desktopOrb = (): OrbTarget => {
  const a = desktopSize();
  return { x: a.w / 2, y: MENUBAR_H + a.h * 0.46, r: Math.min(a.w, a.h) * 0.24, alpha: 1 };
};

function Root() {
  const setup = useQuery({ queryKey: ["setup"], queryFn: setupStatus, staleTime: Infinity, retry: false });
  const [phase, setPhase] = useState<"splash" | "desktop">("splash");
  const [target, setTarget] = useState<OrbTarget>(splashOrb);

  useEffect(() => {
    const place = () => setTarget(phase === "splash" ? splashOrb() : desktopOrb());
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [phase]);

  return (
    <>
      <OrbWallpaper target={target} />
      {phase === "splash" ? (
        <Splash setup={setup.data} setupError={setup.error} onDone={() => setPhase("desktop")} />
      ) : setup.data ? (
        <Desktop setup={setup.data} onRetry={() => setup.refetch()} />
      ) : null}
    </>
  );
}

/* ── 시작 화면: 점이 모여 구체가 되고, 점검 줄이 하나씩 ─────────────── */

type Line = { text: string; ok: boolean | null };

function Splash({ setup, setupError, onDone }: { setup?: SetupStatus; setupError: unknown; onDone: () => void }) {
  const node = useNodeStatus();
  const res = useResources();
  const [mark, setMark] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const skip = useRef(false);
  const live = useRef({ setup, node, res, setupError });
  live.current = { setup, node, res, setupError };

  useEffect(() => {
    let alive = true;
    const wait = async (ms: number) => {
      const end = performance.now() + ms;
      while (!skip.current && alive && performance.now() < end) await new Promise((r) => setTimeout(r, 30));
    };
    const until = async (cond: () => boolean, ms: number) => {
      const end = performance.now() + ms;
      while (!skip.current && alive && !cond() && performance.now() < end) await new Promise((r) => setTimeout(r, 50));
    };
    (async () => {
      setOrbState("loading");
      assemble(2000);
      await wait(700);
      setMark(true);
      await until(() => !!live.current.setup || !!live.current.setupError, 1500);
      const s = live.current.setup;
      const push = (l: Line) => alive && setLines((ls) => [...ls, l]);
      push(s?.ready ? { text: "연결 설정 · 키체인 토큰 확인", ok: true } : { text: "연결 설정 필요", ok: null });
      await wait(320);
      if (s?.ready) {
        await until(() => live.current.node.isFetchedAfterMount || !!live.current.node.error, 4500);
        const n = live.current.node;
        push(n.isFetchedAfterMount && n.data && !n.error ? { text: `${s.node} 연결 · ${n.data.pveversion.split("/").slice(0, 2).join(" ").replace("pve-manager", "Proxmox VE")}`, ok: true } : { text: n.data ? "서버에 연결할 수 없음 · 마지막 값 표시" : "서버에 연결할 수 없음", ok: false });
        await wait(320);
        const g = guestsOf(live.current.res.data);
        if (g.length) push({ text: `가상환경 ${g.filter((x) => x.status === "running").length} / ${g.length} 실행 중`, ok: true });
      } else {
        push({ text: "서버 없이 내 항목만 사용 가능", ok: null });
      }
      await wait(800);
      if (alive) onDone();
    })();
    return () => {
      alive = false;
    };
  }, [onDone]);

  return (
    <div className="splash" onClick={() => (skip.current = true)}>
      <div className="below">
        <div className={`mark ${mark ? "on" : ""}`}>PROXMOX</div>
        <ul className="lines">
          {lines.map((l, i) => (
            <li key={i}>
              <i className={l.ok === true ? "ok" : l.ok === null ? "wait" : "bad"} />
              {l.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ── 바탕화면 ───────────────────────────────────────────────── */

const DESKTOP: { id: AppId; icon: () => ReactNode }[] = [
  { id: "overview", icon: Icon.overview },
  { id: "guests", icon: Icon.guests },
  { id: "storage", icon: Icon.storage },
  { id: "images", icon: Icon.disc },
  { id: "backups", icon: Icon.backup },
  { id: "custom", icon: Icon.custom },
  { id: "alerts", icon: Icon.bell },
];

const ICON_LABEL: Record<AppId, string> = {
  overview: "시스템 현황",
  guests: "가상환경",
  storage: "스토리지",
  images: "이미지",
  backups: "백업",
  custom: "내 항목",
  alerts: "알림",
};

function Desktop({ setup, onRetry }: { setup: SetupStatus; onRetry: () => void }) {
  const wm = useWindows();
  const [guest, setGuest] = useState<number>();
  const health = useHealth(setup.ready);
  const res = useResources();
  const custom = useCustomItems();

  useEffect(() => setOrbState(health.state), [health.state]);

  const qc = useQueryClient();
  const [palette, setPalette] = useState(false);
  const [toast, setToast] = useState<{ text: string; ok: boolean }>();
  const toastTimer = useRef<number>(undefined);
  const notify = useCallback((text: string, ok: boolean) => {
    setToast({ text, ok });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 3500);
  }, []);
  const refresh = useCallback(() => {
    onRetry();
    void qc.invalidateQueries();
  }, [onRetry, qc]);
  const openGuest = useCallback(
    (id: number) => {
      setGuest(id);
      wm.open("guests");
    },
    [wm],
  );

  // 위성: 가상환경 목록을 바탕화면 고리에 알려 줍니다.
  useEffect(() => {
    setSatellites(guestsOf(res.data).map((g) => ({ id: g.vmid!, name: g.name ?? "", on: g.status === "running", load: g.cpu ?? 0 })));
  }, [res.data]);

  // 단축키: ⌘K 빠른 실행 · ⌘1~7 앱 · ⌘R 새로고침
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      } else if (k === "r") {
        e.preventDefault();
        refresh();
      } else if (/^[1-9]$/.test(k)) {
        const app = DESKTOP[Number(k) - 1];
        if (app) {
          e.preventDefault();
          wm.open(app.id);
        }
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [refresh, wm]);

  const stopped = guestsOf(res.data).filter((g) => g.status !== "running").length;
  const alertsWin = wm.wins.find((w) => w.id === "alerts");
  const unread = useUnread(!!alertsWin && !alertsWin.min && wm.active === "alerts");
  const badge: Partial<Record<AppId, number>> = { guests: stopped || undefined, alerts: unread || undefined };
  const dot = `rgb(${ORB_RGB[health.state].join(",")})`;

  const views: Record<AppId, ReactNode> = {
    overview: (
      <>
        {!setup.ready && <SetupBanner status={setup} onRetry={onRetry} />}
        <Overview
          health={health}
          nodeName={setup.node ?? "pve"}
          onOpenGuest={(id) => {
            setGuest(id);
            wm.open("guests");
          }}
          onGo={(p) => wm.open(p)}
        />
      </>
    ),
    guests: <Guests selected={guest} onSelect={setGuest} />,
    storage: <StoragePage />,
    images: <ImagesPage />,
    backups: <Backups />,
    custom: <CustomPage />,
    alerts: <AlertsPage />,
  };

  // 고리 아래 상태 문장 위치 (바탕화면 좌표)
  const [cap, setCap] = useState(() => captionTop());
  useEffect(() => {
    const on = () => setCap(captionTop());
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  const anyOpen = wm.wins.some((w) => !w.min);

  return (
    <div className={`shell-os ${health.lastSeen ? "stale" : ""}`}>
      <MenuBar wm={wm} setup={setup} state={health.state} headline={health.headline} notes={health.notes} onRetry={onRetry} />
      <main className="desktop">
        {health.lastSeen && (
          <div className="stale-ribbon" role="status">
            서버에 연결할 수 없어 <b>{clock(health.lastSeen / 1000)}</b>에 받은 값을 보여 주고 있습니다. 다시 연결되면 자동으로 바뀝니다.
          </div>
        )}
        <div className={`orb-caption ${anyOpen ? "dim" : ""}`} style={{ top: cap }}>
          <span className="cap-node">{setup.node ?? "pve"}</span>
          <strong>{health.headline}</strong>
          {health.messages[0] && health.state !== "ok" && <span className="cap-sub">{health.messages[0]}</span>}
          {health.notes.length > 0 && health.state === "ok" && (
            <span className="cap-note">
              참고 · {health.notes[0]}
              {health.notes.length > 1 ? ` 외 ${health.notes.length - 1}개` : ""}
            </span>
          )}
        </div>

        <ServerWidget state={health.state} onOpen={wm.open} wins={wm.wins} />

        <SatelliteHits guests={guestsOf(res.data)} onOpen={openGuest} />

        {wm.wins.map((w) => (
          <AppWindow key={w.id} win={w} wm={wm} dot={w.id === "overview" ? dot : undefined}>
            <Suspense fallback={<div className="muted pad">불러오는 중…</div>}>{views[w.id]}</Suspense>
          </AppWindow>
        ))}
      </main>
      <Dock wm={wm} badge={badge} customCount={custom.data?.length ?? 0} />
      {palette && <Palette onClose={() => setPalette(false)} openApp={wm.open} openGuest={openGuest} refresh={refresh} notify={notify} />}
      {toast && <div className={`toast ${toast.ok ? "ok" : "bad"}`}>{toast.text}</div>}
    </div>
  );
}

/** 위성 위치에 보이지 않는 버튼을 겹쳐 마우스 올리기·클릭을 받습니다. */
function SatelliteHits({ guests, onOpen }: { guests: { vmid?: number; name?: string; status?: string; cpu?: number }[]; onOpen: (id: number) => void }) {
  const refs = useRef(new Map<number, HTMLButtonElement>());
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      for (const p of satPos) {
        const el = refs.current.get(p.id);
        if (el) {
          el.style.transform = `translate(${p.x - p.r}px, ${p.y - p.r}px)`;
          el.style.width = el.style.height = `${p.r * 2}px`;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <>
      {guests.map((g) => (
        <button
          key={g.vmid}
          className="sat-hit"
          ref={(el) => {
            if (el) refs.current.set(g.vmid!, el);
            else refs.current.delete(g.vmid!);
          }}
          onClick={() => onOpen(g.vmid!)}
          aria-label={`${g.vmid} ${g.name}`}
        >
          <span className="sat-tip">
            <b>
              {g.vmid} {g.name}
            </b>
            <span>{g.status === "running" ? `실행 중 · CPU ${Math.round((g.cpu ?? 0) * 100)}%` : "꺼짐"}</span>
          </span>
        </button>
      ))}
    </>
  );
}

function captionTop() {
  const a = desktopSize();
  return a.h * 0.46 + Math.min(a.w, a.h) * 0.24 * 0.78 + 34;
}

/** 위젯과 바탕화면 가장자리 사이 (App.css .widget top·right와 같음) */
const WIDGET_GAP = 18;

/** Friday의 '오늘' 위젯 자리에 서버 요약. */
function ServerWidget({ state, onOpen, wins }: { state: OrbState; onOpen: (id: AppId) => void; wins: Win[] }) {
  const node = useNodeStatus();
  // 창이 위젯 자리를 가리면 위젯을 숨깁니다 (같은 정보는 시스템 현황 창에 있음).
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: 268, h: 180 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rect = { x: desktopSize().w - WIDGET_GAP - size.w, y: WIDGET_GAP, w: size.w, h: size.h };
  const tucked = coveredByWindow(rect, wins);
  const storage = useStorage();
  const res = useResources();
  const n = node.data;
  const lvm = storage.data?.find((s) => s.storage === "local-lvm");
  const guests = guestsOf(res.data);

  const rows = [
    { label: "CPU", f: n?.cpu, text: n ? pct(n.cpu) : "–" },
    { label: "메모리", f: n ? ratio(n.memory.used, n.memory.total) : undefined, text: n ? `${bytes(n.memory.used, 0)} / ${bytes(n.memory.total, 0)}` : "–" },
    { label: "SSD", f: lvm ? ratio(lvm.used, lvm.total) : undefined, text: lvm ? pct(ratio(lvm.used, lvm.total)) : "–" },
  ];

  return (
    <aside ref={ref} className={`widget w-${state} ${tucked ? "tucked" : ""}`} aria-hidden={tucked}>
      <button className="w-head" onClick={() => onOpen("overview")}>
        <span>서버</span>
        <span className="muted small">{n ? "실시간" : "연결 안 됨"}</span>
      </button>
      {rows.map((r) => (
        <div className="w-row" key={r.label}>
          <span className="w-label">{r.label}</span>
          <div className={`bar thin lv-${r.f == null ? "none" : r.f >= 0.85 ? "bad" : r.f >= 0.7 ? "warn" : "ok"}`}>
            <i style={{ width: `${Math.min(1, r.f ?? 0) * 100}%` }} />
          </div>
          <span className="w-val">{r.text}</span>
        </div>
      ))}
      {guests.length > 0 && (
        <button className="w-guests" onClick={() => onOpen("guests")}>
          {guests.map((g) => (
            <span key={g.id} className={`w-g ${g.status === "running" ? "on" : "off"}`} title={`${g.vmid} ${g.name}`}>
              <i />
              {g.name}
            </span>
          ))}
        </button>
      )}
    </aside>
  );
}

/* ── 위쪽 메뉴바 ─────────────────────────────────────────── */

function MenuBar({
  wm,
  setup,
  state,
  headline,
  notes,
  onRetry,
}: {
  wm: ReturnType<typeof useWindows>;
  setup: SetupStatus;
  state: OrbState;
  headline: string;
  notes: string[];
  onRetry: () => void;
}) {
  const qc = useQueryClient();
  const fetching = useIsFetching();
  const node = useNodeStatus();
  const [time, setTime] = useState("");
  useEffect(() => {
    const tick = () =>
      setTime(new Date().toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  const online = !node.error && !!node.data;
  const stale = !!node.error && !!node.data;
  const connText = useMemo(
    () =>
      online
        ? setup.base_url?.replace(/^https:\/\//, "").replace(/:8006$/, "")
        : stale
          ? `연결 끊김 · 마지막 ${clock(node.dataUpdatedAt / 1000)}`
          : setup.ready
            ? "연결 안 됨"
            : "설정 필요",
    [online, stale, setup, node.dataUpdatedAt],
  );
  const activeTitle = wm.active ? APP_META[wm.active].title : "바탕화면";

  return (
    <header className="menubar">
      <button className="mb-brand" onClick={() => wm.open("overview")} title="시스템 현황 열기">
        <MiniOrb size={20} />
        <strong>Proxmox</strong>
      </button>
      <span className="mb-active">{activeTitle}</span>
      <span className={`mb-state s-${state}`}>{headline}</span>
      {notes.length > 0 && (
        <span className="mb-note" title={notes.join("\n")} aria-label={`참고 ${notes.length}개: ${notes.join(", ")}`}>
          참고 {notes.length}
        </span>
      )}
      <div className="mb-right">
        <button className="mb-search" onClick={() => dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))} title="빠른 실행">
          <Icon.search />
          <span>검색</span>
          <kbd>⌘K</kbd>
        </button>
        <button
          className="mb-btn"
          title="새로고침"
          aria-label="새로고침"
          onClick={() => {
            onRetry();
            qc.invalidateQueries();
          }}
        >
          <span className={fetching > 0 ? "spin" : ""}>
            <Icon.refresh />
          </span>
        </button>
        <span className={`mb-conn ${online ? "on" : "off"}`} title={setup.token_id ? `읽기 전용 · ${setup.token_id}` : "읽기 전용"}>
          <i />
          {setup.node ?? "pve"} · {connText}
        </span>
        <span className="mb-clock">{time}</span>
      </div>
    </header>
  );
}

/* ── 아래 독 ────────────────────────────────────────────────── */

function Dock({ wm, badge, customCount }: { wm: ReturnType<typeof useWindows>; badge: Partial<Record<AppId, number>>; customCount: number }) {
  return (
    <nav className="dock" aria-label="앱">
      {DESKTOP.map(({ id, icon: I }) => {
        const w = wm.wins.find((x) => x.id === id);
        const click = () => (w ? wm.toggleFromTask(id) : wm.open(id));
        return (
          <button key={id} className={`dock-item ${w ? "open" : ""} ${wm.active === id && w && !w.min ? "active" : ""}`} onClick={click} title={ICON_LABEL[id]}>
            <span className="tile">
              <I />
            </span>
            {badge[id] ? <span className="badge">{badge[id]}</span> : null}
            {id === "custom" && customCount ? <span className="badge soft">{customCount}</span> : null}
            <span className="dock-label">{ICON_LABEL[id]}</span>
            <i className="dock-dot" />
          </button>
        );
      })}
    </nav>
  );
}

/** 설정이 덜 됐어도 대시보드는 띄우고, 무엇이 빠졌는지만 알려 줍니다. */
function SetupBanner({ status, onRetry }: { status: SetupStatus; onRetry: () => void }) {
  return (
    <div className="banner">
      <div>
        <strong>서버 연결 설정이 아직 끝나지 않았습니다.</strong> <span className="muted small">내 항목은 지금도 쓸 수 있습니다.</span>
        <ul>
          {status.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <span className="muted small">
          서버에 접속되는 상태에서 <code>scripts/setup-token.sh</code>를 실행하세요
        </span>
      </div>
      <button onClick={onRetry}>다시 확인</button>
    </div>
  );
}
