import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { openRdp, openSsh, openWebConsole, sshCommand, useAccess, useSaveAccess, useSetup, type Access } from "../access";
import { Icon } from "../icons";
import { pveGet, type GuestKind, type Resource, type RrdPoint, type Snapshot } from "../api";
import { useCustomItems } from "../custom";
import { allocation, guestsOf, HOST_MEM_NOTE, memView, useMemSource, useNodeStatus, useResources, useStorage } from "../data";
import { bytes, dateTime, level, pct, rate, ratio, uptime } from "../format";
import { Card, ErrorBox, Loading, MiniBar, Status, TimeChart } from "../ui";
import { CustomTile } from "./Custom";

type Filter = "all" | "running" | "stopped";

export function Guests({ selected, onSelect }: { selected?: number; onSelect: (vmid?: number) => void }) {
  const res = useResources();
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<"cards" | "table">("cards");

  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;

  const all = guestsOf(res.data);
  const guests = all.filter((g) => filter === "all" || (filter === "running" ? g.status === "running" : g.status !== "running"));
  const current = all.find((g) => g.vmid === selected);
  const running = all.filter((g) => g.status === "running").length;

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="seg">
          {(
            [
              ["all", `전체 ${all.length}`],
              ["running", `실행 중 ${running}`],
              ["stopped", `꺼짐 ${all.length - running}`],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button key={id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="seg">
          <button className={view === "cards" ? "on" : ""} onClick={() => setView("cards")}>
            카드
          </button>
          <button className={view === "table" ? "on" : ""} onClick={() => setView("table")}>
            표
          </button>
        </div>
      </div>

      <AllocStrip guests={all} running={running} />

      <div className={current ? "split" : ""}>
        {view === "cards" ? (
          <div className="guest-grid">
            {guests.map((g) => (
              <GuestCard key={g.id} guest={g} active={g.vmid === current?.vmid} onClick={() => onSelect(g.vmid)} />
            ))}
          </div>
        ) : (
          <Card title="가상환경 목록">
            <GuestTable guests={guests} selected={current?.vmid} onSelect={onSelect} />
          </Card>
        )}
        {current && <GuestDetail key={current.id} guest={current} onClose={() => onSelect(undefined)} />}
      </div>
    </div>
  );
}

/** 가상환경에 나눠 준 자원 합계 (서버 대비). */
function AllocStrip({ guests, running }: { guests: Resource[]; running: number }) {
  const node = useNodeStatus();
  const storage = useStorage();
  const ssd = storage.data?.find((s) => s.storage === "local-lvm");
  const items = allocation(guests, node.data, ssd);
  const over = items.filter((i) => i.level !== "ok").map((i) => i.label);
  return (
    <div className="alloc-strip" title={over.length ? `서버보다 많이 나눠 준 항목: ${over.join(", ")}` : undefined}>
      <div className="alloc-item">
        <span className="alloc-label">실행</span>
        <strong className="mono">
          {running} / {guests.length}
        </strong>
      </div>
      {items.map((i) => (
        <div className={`alloc-item lv-${i.fraction == null ? "none" : i.level}`} key={i.label}>
          <span className="alloc-label">{i.label} 할당</span>
          <strong className="mono">{i.text}</strong>
          <div className="bar thin">
            <i style={{ width: `${Math.min(1, i.fraction ?? 0) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function GuestCard({ guest: g, active, onClick }: { guest: Resource; active?: boolean; onClick: () => void }) {
  const on = g.status === "running";
  const mem = memView(g, useMemSource(g));
  return (
    <button className={`guest-card ${active ? "active" : ""} ${on ? "" : "is-off"}`} onClick={onClick}>
      <div className="gc-top">
        <span className="gc-id">{g.vmid}</span>
        <span className="kind">{g.type === "lxc" ? "LXC" : "VM"}</span>
        <Status status={g.status} />
      </div>
      <div className="gc-name">{g.name}</div>
      <div className="gc-meters">
        <MiniBar label="CPU" fraction={on ? g.cpu : undefined} text={on ? pct(g.cpu) : "–"} />
        <MiniBar label="메모리" fraction={mem.fraction} text={mem.text} note={mem.byHost ? HOST_MEM_NOTE : undefined} />
      </div>
      <div className="gc-foot">
        <span>{g.maxcpu ?? "–"} vCPU</span>
        <span>디스크 {bytes(g.maxdisk, 0)}</span>
        <span>{on ? uptime(g.uptime) : "꺼짐"}</span>
      </div>
    </button>
  );
}

function GuestTable({ guests, selected, onSelect }: { guests: Resource[]; selected?: number; onSelect: (v?: number) => void }) {
  return (
    <table className="table hover">
      <thead>
        <tr>
          <th>ID</th>
          <th>이름</th>
          <th>상태</th>
          <th className="r">CPU</th>
          <th className="r">메모리</th>
          <th className="r">디스크</th>
          <th className="r">가동</th>
        </tr>
      </thead>
      <tbody>
        {guests.map((g) => (
          <tr key={g.id} className={g.vmid === selected ? "sel" : ""} onClick={() => onSelect(g.vmid)}>
            <td className="mono">{g.vmid}</td>
            <td>
              {g.name} <span className="kind">{g.type === "lxc" ? "LXC" : "VM"}</span>
            </td>
            <td>
              <Status status={g.status} />
            </td>
            <td className={`r mono lv-${level(g.cpu)}`}>{g.status === "running" ? pct(g.cpu) : "–"}</td>
            <MemCell guest={g} />
            <td className="r mono">{bytes(g.maxdisk, 0)}</td>
            <td className="r mono">{uptime(g.uptime)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 표의 메모리 칸. 행마다 메모리 출처를 따로 확인합니다. */
function MemCell({ guest }: { guest: Resource }) {
  const mem = memView(guest, useMemSource(guest));
  return (
    <td className={`r mono ${mem.byHost ? "by-host" : ""}`} title={mem.byHost ? HOST_MEM_NOTE : undefined}>
      {mem.text}
    </td>
  );
}

type GuestConfig = Record<string, string | number | undefined>;

const CONFIG_KEYS: [string, string][] = [
  ["cores", "CPU 코어"],
  ["memory", "메모리(MB)"],
  ["balloon", "메모리 풍선"],
  ["ostype", "OS 종류"],
  ["bios", "펌웨어"],
  ["net0", "네트워크"],
  ["scsi0", "디스크"],
  ["rootfs", "디스크"],
  ["mp0", "추가 디스크"],
  ["onboot", "자동 시작"],
  ["agent", "Guest Agent"],
];

function GuestDetail({ guest, onClose }: { guest: Resource; onClose: () => void }) {
  const kind = guest.type as GuestKind;
  const base = `/nodes/{node}/${kind}/${guest.vmid}`;
  const custom = useCustomItems();
  const linked = (custom.data ?? []).filter((c) => c.guest === guest.vmid);

  const rrd = useQuery({
    queryKey: ["guest-rrd", guest.vmid],
    queryFn: () => pveGet<RrdPoint[]>(`${base}/rrddata?timeframe=hour&cf=AVERAGE`),
    refetchInterval: 60_000,
  });
  const snaps = useQuery({ queryKey: ["snapshots", guest.vmid], queryFn: () => pveGet<Snapshot[]>(`${base}/snapshot`) });
  const config = useQuery({ queryKey: ["config", guest.vmid], queryFn: () => pveGet<GuestConfig>(`${base}/config`) });
  const memSource = useMemSource(guest);
  // VM은 balloon 키가 없으면 풍선이 켜진 기본값입니다.
  const cfg = config.data && kind === "qemu" ? { balloon: "on", ...config.data } : config.data;

  const points = (rrd.data ?? []).filter((p) => p.cpu != null);
  const usage = points.map((p) => ({ time: p.time, cpu: p.cpu, mem: ratio(p.mem ?? p.memused, p.maxmem ?? p.memtotal) }));
  const net = points.map((p) => ({ time: p.time, netin: p.netin, netout: p.netout }));
  const snapshotList = (snaps.data ?? []).filter((s) => s.name !== "current").sort((a, b) => (b.snaptime ?? 0) - (a.snaptime ?? 0));
  const desc = typeof config.data?.description === "string" ? decode(config.data.description) : "";

  return (
    <div className="detail">
      <Card
        title={`${guest.vmid} · ${guest.name}`}
        extra={
          <div className="row">
            <Status status={guest.status} />
            <button className="icon-btn" onClick={onClose} title="닫기">
              ✕
            </button>
          </div>
        }
      >
        {config.error ? (
          <ErrorBox error={config.error} />
        ) : !config.data ? (
          <Loading />
        ) : (
          <>
            <dl className="kv">
              {CONFIG_KEYS.filter(([k]) => cfg?.[k] != null).map(([k, label]) => (
                <div className="kv-row" key={k}>
                  <dt>{label}</dt>
                  <dd className="mono">{formatConfig(k, cfg?.[k])}</dd>
                </div>
              ))}
            </dl>
            {memSource === "host" && <BalloonHint guest={guest} balloonOff={Number(config.data.balloon) === 0} />}
            {desc && <p className="desc">{desc}</p>}
          </>
        )}
      </Card>

      <ConnectCard guest={guest} />

      {linked.length > 0 && (
        <Card title="연결된 내 항목">
          <div className="custom-grid small">
            {linked.map((c) => (
              <CustomTile key={c.id} item={c} />
            ))}
          </div>
        </Card>
      )}

      <Card title="최근 1시간 · CPU / 메모리">
        {rrd.error ? (
          <ErrorBox error={rrd.error} />
        ) : (
          <TimeChart
            data={usage}
            max={1}
            height={150}
            format={(v) => pct(v)}
            series={[
              { key: "cpu", name: "CPU", color: "var(--c1)" },
              { key: "mem", name: memSource === "host" ? "메모리(호스트 점유)" : "메모리", color: "var(--c2)" },
            ]}
          />
        )}
      </Card>

      <Card title="최근 1시간 · 네트워크">
        {rrd.error ? (
          <ErrorBox error={rrd.error} />
        ) : (
          <TimeChart
            data={net}
            height={130}
            format={(v) => rate(v)}
            series={[
              { key: "netin", name: "받음", color: "var(--c3)" },
              { key: "netout", name: "보냄", color: "var(--c4)" },
            ]}
          />
        )}
      </Card>

      <Card title={`스냅샷 ${snapshotList.length}개`}>
        {snaps.error ? (
          <ErrorBox error={snaps.error} />
        ) : snapshotList.length === 0 ? (
          <div className="muted pad">스냅샷 없음</div>
        ) : (
          <table className="table compact">
            <tbody>
              {snapshotList.map((s) => (
                <tr key={s.name}>
                  <td className="mono">{s.name}</td>
                  <td className="mono nowrap">{dateTime(s.snaptime)}</td>
                  <td className="muted">{s.description?.trim()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function formatConfig(key: string, v: string | number | undefined): string {
  if (v == null) return "–";
  if (key === "onboot") return Number(v) ? "켜짐" : "꺼짐";
  if (key === "balloon") return v === "on" ? "켜짐" : Number(v) === 0 ? "꺼짐" : `켜짐 · 최소 ${v} MB`;
  if (key === "agent") return String(v).startsWith("1") ? "켜짐" : "꺼짐";
  if (key === "net0") return String(v).replace(/(virtio|e1000|vmxnet3)=[0-9A-F:]+,?/i, "$1 ");
  return String(v);
}

/** 게스트 안 메모리 사용량을 못 받는 VM: 왜 100%처럼 보이는지와 켜는 방법. */
function BalloonHint({ guest, balloonOff }: { guest: Resource; balloonOff: boolean }) {
  return (
    <div className="web-hint mem-hint">
      <p>
        메모리 사용량은 <b>실제 사용량이 아닙니다</b>. 게스트 안 사용량을 받지 못해 Proxmox가 할당한 {bytes(guest.maxmem, 0)}를 통째로 사용 중으로
        셉니다.{" "}
        {balloonOff ? (
          <>
            <b>메모리 풍선이 꺼져 있습니다.</b> 켜려면 Proxmox 웹 UI → 이 VM → 하드웨어 → 메모리 → <b>Ballooning Device</b> 켜기(또는{" "}
            <code>qm set {guest.vmid} --delete balloon</code>) 후 VM을 <b>완전히 껐다 켜세요</b>(재시작으로는 적용 안 됨). Windows는 VirtIO 드라이버의
            BalloonService가 있어야 합니다.
          </>
        ) : (
          <>
            풍선 장치는 켜져 있지만 게스트의 풍선 드라이버가 응답하지 않습니다. Windows는 <b>BalloonService</b> 실행 여부, Linux는{" "}
            <code>virtio_balloon</code> 모듈을 확인하세요.
          </>
        )}
      </p>
    </div>
  );
}

/** PVE는 description을 URL 인코딩해 둘 때가 있습니다. */
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/* ── 콘솔 접속: 터미널(SSH) · 웹 콘솔 · 원격 데스크톱 ───────────────── */

function ConnectCard({ guest }: { guest: Resource }) {
  const setup = useSetup();
  const access = useAccess();
  const save = useSaveAccess();
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [webHint, setWebHint] = useState(false);
  const a: Access = access.data?.[String(guest.vmid)] ?? {};
  const cmd = sshCommand(a);
  const base = setup.data?.base_url;
  const node = setup.data?.node ?? "pve";

  const run = async (label: string, f: () => Promise<unknown>) => {
    setMsg(undefined);
    try {
      await f();
      setMsg({ ok: true, text: `${label} 열었습니다` });
    } catch (e) {
      setMsg({ ok: false, text: String(e) });
    }
  };

  return (
    <Card
      title="콘솔 접속"
      extra={
        <button className="link-btn" onClick={() => setEditing((v) => !v)}>
          {editing ? "닫기" : "접속 설정"}
        </button>
      }
    >
      <div className="connect">
        <button className="primary" disabled={!a.ssh} onClick={() => run("터미널을", () => openSsh(guest, a))} title={cmd ?? "접속 설정에서 SSH 대상을 넣으세요"}>
          <Icon.terminal /> 터미널
        </button>
        <button disabled={!base} onClick={() => {
            if (!base) return;
            setWebHint(true);
            void run("웹 콘솔을", () => openWebConsole(base, node, guest));
          }} title="브라우저에서 Proxmox 웹 UI의 이 가상환경 콘솔 탭을 엽니다">
          <Icon.screen /> 웹 콘솔
        </button>
        {a.rdp && (
          <button onClick={() => run("원격 데스크톱을", () => openRdp(a))} title={`${a.rdp}:${a.rdpPort ?? 3389}`}>
            <Icon.desktop /> 원격 데스크톱
          </button>
        )}
      </div>
      {cmd && (
        <div className="cmd-line">
          <code>{cmd}</code>
          <button className="link-btn" onClick={() => void navigator.clipboard.writeText(cmd).then(() => setMsg({ ok: true, text: "명령을 복사했습니다" }))}>
            복사
          </button>
        </div>
      )}
      {msg && <div className={`connect-msg ${msg.ok ? "ok" : "bad"}`}>{msg.text}</div>}
      {webHint && base && (
        <div className="web-hint">
          <p>
            브라우저에 Proxmox 로그인 창이 나오면 <b>root · 비밀번호 · OTP</b>로 로그인하세요. 로그인하면 이 가상환경의 콘솔 탭이 바로 열립니다.
          </p>
        </div>
      )}
      {editing && (
        <AccessForm
          value={a}
          onSave={(v) => {
            save.mutate({ ...(access.data ?? {}), [String(guest.vmid)]: v });
            setEditing(false);
          }}
        />
      )}
    </Card>
  );
}

function AccessForm({ value, onSave }: { value: Access; onSave: (a: Access) => void }) {
  const [f, setF] = useState<Access>(value);
  const set = <K extends keyof Access>(k: K, v: Access[K]) => setF((p) => ({ ...p, [k]: v }));
  const num = (v: string) => (v.trim() ? Number(v) : undefined);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      ssh: f.ssh?.trim() || undefined,
      port: f.port || undefined,
      cmd: f.cmd?.trim() || undefined,
      rdp: f.rdp?.trim() || undefined,
      rdpPort: f.rdpPort || undefined,
      rdpUser: f.rdpUser?.trim() || undefined,
    });
  };
  return (
    <form className="access-form" onSubmit={submit}>
      <label>
        SSH 대상
        <input value={f.ssh ?? ""} onChange={(e) => set("ssh", e.target.value)} placeholder="dev · pve · user@192.168.0.20" />
      </label>
      <label className="narrow">
        포트
        <input value={f.port ?? ""} onChange={(e) => set("port", num(e.target.value))} placeholder="22" inputMode="numeric" />
      </label>
      <label className="full">
        접속 후 실행 (선택)
        <input value={f.cmd ?? ""} onChange={(e) => set("cmd", e.target.value)} placeholder="예) pct enter 110 — 컨테이너는 호스트를 거쳐 들어갑니다" />
      </label>
      <label>
        원격 데스크톱 주소 (Windows)
        <input value={f.rdp ?? ""} onChange={(e) => set("rdp", e.target.value)} placeholder="192.168.0.10" />
      </label>
      <label className="narrow">
        포트
        <input value={f.rdpPort ?? ""} onChange={(e) => set("rdpPort", num(e.target.value))} placeholder="3389" inputMode="numeric" />
      </label>
      <p className="muted small full">SSH는 Mac의 ~/.ssh/config(키·별칭·ProxyJump)를 그대로 씁니다. 비밀번호는 저장하지 않습니다.</p>
      <div className="modal-actions full">
        <button type="submit" className="primary">
          저장
        </button>
      </div>
    </form>
  );
}
