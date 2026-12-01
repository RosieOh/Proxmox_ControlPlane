import { useCustomItems } from "../custom";
import { guestsOf, nodeChart, STORAGE_LABEL, useNodeRrd, useNodeStatus, useResources, useStorage } from "../data";
import { bytes, pct, rate, ratio, uptime } from "../format";
import { Card, Kpi, Loading, Meter, TimeChart } from "../ui";
import { MiniOrb, type OrbState } from "../Orb";
import { CustomTile } from "./Custom";
import { GuestCard } from "./Guests";

type Health = { state: OrbState; headline: string; messages: string[] };

export function Overview({
  health,
  nodeName,
  onOpenGuest,
  onGo,
}: {
  health: Health;
  nodeName: string;
  onOpenGuest: (vmid?: number) => void;
  onGo: (page: "guests" | "custom") => void;
}) {
  const node = useNodeStatus();
  const res = useResources();
  const storage = useStorage();
  const rrd = useNodeRrd();
  const custom = useCustomItems();

  const n = node.data;
  const guests = guestsOf(res.data);
  const running = guests.filter((g) => g.status === "running").length;
  const lvm = storage.data?.find((s) => s.storage === "local-lvm");
  const hdd = storage.data?.find((s) => s.storage === "hdd");

  const allocMem = guests.reduce((s, g) => s + (g.maxmem ?? 0), 0);
  const allocCpu = guests.reduce((s, g) => s + (g.maxcpu ?? 0), 0);
  const allocDisk = guests.reduce((s, g) => s + (g.maxdisk ?? 0), 0);

  const chart = nodeChart(rrd.data);
  const pinned = (custom.data ?? []).filter((c) => c.pinned);
  const offline = !!node.error;

  return (
    <div className="stack">
      {/* 상태 한 줄 요약 + 구체 */}
      <section className={`hero h-${health.state}`}>
        <div className="hero-orb">
          <MiniOrb size={64} dot={0.9} />
        </div>
        <div className="hero-text">
          <span className="hero-node">{nodeName}</span>
          <h2>{health.headline}</h2>
          {health.messages.length > 0 ? (
            <ul>
              {health.messages.slice(0, 4).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : (
            n && (
              <p className="muted">
                {n.pveversion.split("/").slice(0, 2).join(" ").replace("pve-manager", "Proxmox VE")} · 가동 {uptime(n.uptime)} · 부하{" "}
                {n.loadavg.join(" / ")}
              </p>
            )
          )}
        </div>
      </section>

      {/* 핵심 지표 */}
      <div className="kpis">
        <Kpi label="CPU" value={n ? pct(n.cpu) : "–"} sub={n ? `${n.cpuinfo.cpus}스레드 · 부하 ${n.loadavg[0]}` : "연결 안 됨"} fraction={n?.cpu} />
        <Kpi
          label="메모리"
          value={n ? pct(ratio(n.memory.used, n.memory.total)) : "–"}
          sub={n ? `${bytes(n.memory.used)} / ${bytes(n.memory.total, 0)}` : "연결 안 됨"}
          fraction={n ? ratio(n.memory.used, n.memory.total) : undefined}
        />
        <Kpi
          label="SSD · VM 디스크"
          value={lvm ? pct(ratio(lvm.used, lvm.total)) : "–"}
          sub={lvm ? `${bytes(lvm.used)} / ${bytes(lvm.total, 0)}` : "연결 안 됨"}
          fraction={lvm ? ratio(lvm.used, lvm.total) : undefined}
          warn={0.7}
          bad={0.8}
        />
        <Kpi
          label="HDD · 백업"
          value={hdd ? pct(ratio(hdd.used, hdd.total)) : "–"}
          sub={hdd ? `${bytes(hdd.used)} / ${bytes(hdd.total, 0)}` : "연결 안 됨"}
          fraction={hdd ? ratio(hdd.used, hdd.total) : undefined}
        />
        <Kpi label="가상환경" value={res.data ? `${running} / ${guests.length}` : "–"} sub={res.data ? "실행 중 / 전체" : "연결 안 됨"} />
        <Kpi label="가동 시간" value={n ? uptime(n.uptime) : "–"} sub={n ? n.pveversion.replace("pve-manager/", "PVE ").split("/")[0] : "연결 안 됨"} />
      </div>

      {/* 시스템 현황 */}
      <div className="cols-2-1">
        <Card title="시스템 현황 · 최근 1시간">
          {rrd.error ? (
            <div className="chart-empty">그래프를 불러올 수 없습니다</div>
          ) : !rrd.data ? (
            <Loading />
          ) : (
            <>
              <TimeChart
                data={chart}
                max={1}
                height={190}
                format={(v) => pct(v)}
                series={[
                  { key: "cpu", name: "CPU", color: "var(--c1)" },
                  { key: "mem", name: "메모리", color: "var(--c2)" },
                ]}
              />
              <TimeChart
                data={chart}
                height={110}
                format={(v) => rate(v)}
                series={[
                  { key: "netin", name: "받음", color: "var(--c3)" },
                  { key: "netout", name: "보냄", color: "var(--c4)" },
                ]}
              />
            </>
          )}
        </Card>

        <Card title="자원 할당">
          {!n || !res.data ? (
            <div className="chart-empty">{offline ? "연결 안 됨" : "불러오는 중…"}</div>
          ) : (
            <div className="meters">
              <Meter
                label="vCPU (VM에 나눠 준 합계)"
                fraction={ratio(allocCpu, n.cpuinfo.cpus)}
                detail={`${allocCpu} / ${n.cpuinfo.cpus}스레드`}
                warn={1.5}
                bad={3}
              />
              <Meter
                label="메모리 (VM에 나눠 준 합계)"
                fraction={ratio(allocMem, n.memory.total)}
                detail={`${bytes(allocMem, 0)} / ${bytes(n.memory.total, 0)}`}
                warn={0.9}
                bad={1}
                note={allocMem > n.memory.total ? "서버 메모리를 넘었습니다. VM이 강제 종료될 수 있습니다." : undefined}
              />
              <Meter
                label="디스크 (VM에 약속한 크기)"
                fraction={lvm ? ratio(allocDisk, lvm.total) : undefined}
                detail={`${bytes(allocDisk, 0)} / SSD ${bytes(lvm?.total, 0)}`}
                warn={1.5}
                bad={3}
                note="thin 방식이라 넘어도 되지만, 실제 사용량(위 SSD)이 80%를 넘지 않게 관리하세요."
              />
              {(storage.data ?? [])
                .filter((s) => s.active && s.total && s.storage === "local")
                .map((s) => (
                  <Meter
                    key={s.storage}
                    label={`${s.storage} · ${STORAGE_LABEL[s.storage] ?? s.type}`}
                    fraction={ratio(s.used, s.total)}
                    detail={`${bytes(s.used)} / ${bytes(s.total, 0)}`}
                  />
                ))}
            </div>
          )}
        </Card>
      </div>

      {/* 가상환경 현황 */}
      <section>
        <div className="section-h">
          <h3>가상환경 현황</h3>
          <button className="link-btn" onClick={() => onGo("guests")}>
            전체 보기 →
          </button>
        </div>
        {res.error && !res.data ? (
          <div className="chart-empty">연결 안 됨</div>
        ) : !res.data ? (
          <Loading />
        ) : (
          <div className="guest-grid">
            {guests.map((g) => (
              <GuestCard key={g.id} guest={g} onClick={() => onOpenGuest(g.vmid)} />
            ))}
          </div>
        )}
      </section>

      {/* 내 항목 */}
      <section>
        <div className="section-h">
          <h3>내 항목</h3>
          <button className="link-btn" onClick={() => onGo("custom")}>
            관리 →
          </button>
        </div>
        {pinned.length === 0 ? (
          <div className="chart-empty">
            개요에 표시할 항목이 없습니다. <button className="link-btn" onClick={() => onGo("custom")}>내 항목</button>에서 추가하세요.
          </div>
        ) : (
          <div className="custom-grid">
            {pinned.map((c) => (
              <CustomTile key={c.id} item={c} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
