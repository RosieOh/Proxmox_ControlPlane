import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openRdp, openSsh, openWebConsole, useAccess, useSetup } from "./access";
import { isSafeUrl, useCustomItems } from "./custom";
import { guestsOf, useResources } from "./data";
import { Icon } from "./icons";
import { APP_META, type AppId } from "./wm";

/** ⌘K 빠른 실행: 앱 · 가상환경(열기·터미널·웹 콘솔·원격 데스크톱) · 내 항목 · 새로고침. */
type Action = { id: string; group: string; label: string; hint?: string; icon?: ReactNode; run: () => unknown };

export function Palette({
  onClose,
  openApp,
  openGuest,
  refresh,
  notify,
}: {
  onClose: () => void;
  openApp: (id: AppId) => void;
  openGuest: (vmid: number) => void;
  refresh: () => void;
  notify: (text: string, ok: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const res = useResources();
  const access = useAccess();
  const setup = useSetup();
  const custom = useCustomItems();
  const listRef = useRef<HTMLDivElement>(null);

  const actions = useMemo<Action[]>(() => {
    const out: Action[] = [];
    const wrap = (label: string, f: () => Promise<unknown>) => () =>
      f().then(
        () => notify(`${label} 열었습니다`, true),
        (e) => notify(String(e), false),
      );
    (Object.keys(APP_META) as AppId[]).forEach((id, i) =>
      out.push({ id: `app-${id}`, group: "앱", label: APP_META[id].title, hint: `⌘${i + 1}`, run: () => openApp(id) }),
    );
    for (const g of guestsOf(res.data)) {
      const name = `${g.vmid} ${g.name ?? ""}`;
      const a = access.data?.[String(g.vmid)];
      out.push({ id: `g-${g.vmid}`, group: "가상환경", label: `${name} 열기`, hint: g.status === "running" ? "실행 중" : "꺼짐", icon: <Icon.guests />, run: () => openGuest(g.vmid!) });
      if (a?.ssh) out.push({ id: `ssh-${g.vmid}`, group: "가상환경", label: `${name} 터미널`, hint: a.ssh, icon: <Icon.terminal />, run: wrap("터미널을", () => openSsh(g, a)) });
      if (setup.data?.base_url)
        out.push({ id: `web-${g.vmid}`, group: "가상환경", label: `${name} 웹 콘솔`, hint: "브라우저", icon: <Icon.screen />, run: wrap("웹 콘솔을", () => openWebConsole(setup.data!.base_url!, setup.data!.node ?? "pve", g)) });
      if (a?.rdp) out.push({ id: `rdp-${g.vmid}`, group: "가상환경", label: `${name} 원격 데스크톱`, hint: a.rdp, icon: <Icon.desktop />, run: wrap("원격 데스크톱을", () => openRdp(a)) });
    }
    for (const c of custom.data ?? []) {
      if (isSafeUrl(c.url)) out.push({ id: `c-${c.id}`, group: "내 항목", label: c.name, hint: c.url, icon: <Icon.custom />, run: () => openUrl(c.url!) });
    }
    out.push({ id: "refresh", group: "동작", label: "새로고침", hint: "⌘R", icon: <Icon.refresh />, run: refresh });
    return out;
  }, [res.data, access.data, setup.data, custom.data, openApp, openGuest, refresh, notify]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return actions.filter((a) => words.every((w) => `${a.group} ${a.label} ${a.hint ?? ""}`.toLowerCase().includes(w)));
  }, [actions, q]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(".pal-item.on")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const go = (a?: Action) => {
    if (!a) return;
    onClose();
    void a.run();
  };

  let lastGroup = "";
  return (
    <div className="modal-back pal-back" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="pal-input">
          <Icon.search />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="앱, 가상환경, 터미널, 웹 콘솔, 내 항목 검색"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(shown.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(shown[sel]);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="pal-list" ref={listRef}>
          {shown.length === 0 && <div className="muted pad small">찾는 항목이 없습니다</div>}
          {shown.map((a, i) => {
            const head = a.group !== lastGroup ? <div className="pal-group">{a.group}</div> : null;
            lastGroup = a.group;
            return (
              <div key={a.id}>
                {head}
                <button className={`pal-item ${i === sel ? "on" : ""}`} onMouseMove={() => setSel(i)} onClick={() => go(a)}>
                  <span className="pal-icon">{a.icon ?? <Icon.overview />}</span>
                  <span className="pal-label">{a.label}</span>
                  {a.hint && <span className="pal-hint">{a.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
