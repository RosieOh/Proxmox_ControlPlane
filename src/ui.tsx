import type { ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { clock, level, pct } from "./format";

export function Card({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <header className="card-h">
        <h3>{title}</h3>
        {extra}
      </header>
      {children}
    </section>
  );
}

export function Meter({
  label,
  fraction,
  detail,
  warn,
  bad,
  note,
}: {
  label: string;
  fraction?: number;
  detail: string;
  warn?: number;
  bad?: number;
  note?: string;
}) {
  const lv = level(fraction, warn, bad);
  const width = Math.min(1, fraction ?? 0) * 100;
  return (
    <div className={`meter ${lv}`}>
      <div className="meter-top">
        <span className="meter-label">{label}</span>
        <span className="meter-pct">{pct(fraction)}</span>
      </div>
      <div className="bar">
        <i style={{ width: `${width}%` }} />
      </div>
      <div className="meter-detail">{detail}</div>
      {note && <div className="meter-note">{note}</div>}
    </div>
  );
}

export function Kpi({
  label,
  value,
  sub,
  fraction,
  warn,
  bad,
}: {
  label: string;
  value: string;
  sub?: string;
  fraction?: number;
  warn?: number;
  bad?: number;
}) {
  const lv = fraction == null ? "none" : level(fraction, warn, bad);
  return (
    <div className={`kpi lv-${lv}`}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      {fraction != null && (
        <div className="bar thin">
          <i style={{ width: `${Math.min(1, fraction) * 100}%` }} />
        </div>
      )}
      {sub && <span className="kpi-sub">{sub}</span>}
    </div>
  );
}

export function MiniBar({ label, fraction, text, note }: { label: string; fraction?: number; text: string; note?: string }) {
  const lv = level(fraction);
  return (
    <div className={`mini lv-${fraction == null ? "none" : lv} ${note ? "has-note" : ""}`} title={note}>
      <span className="mini-label">{label}</span>
      <div className="bar thin">
        <i style={{ width: `${Math.min(1, fraction ?? 0) * 100}%` }} />
      </div>
      <span className="mini-text">{text}</span>
    </div>
  );
}

export function Status({ status }: { status?: string }) {
  const s = status ?? "unknown";
  const label: Record<string, string> = { running: "실행 중", stopped: "꺼짐", paused: "일시정지", unknown: "알 수 없음" };
  return (
    <span className={`status s-${s}`}>
      <i />
      {label[s] ?? s}
    </span>
  );
}

export function TaskResult({ status, running }: { status?: string; running: boolean }) {
  if (running) return <span className="pill info">진행 중</span>;
  if (status === "OK") return <span className="pill ok">성공</span>;
  if (status?.startsWith("WARNINGS")) return <span className="pill warn">경고</span>;
  return (
    <span className="pill bad" title={status}>
      실패
    </span>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return <div className="error">{String(error)}</div>;
}

export function Loading() {
  return <div className="muted pad">불러오는 중…</div>;
}

export type Series = { key: string; name: string; color: string };

export function TimeChart({
  data,
  series,
  format,
  height = 180,
  max,
}: {
  data: Record<string, number | undefined>[];
  series: Series[];
  format: (v: number) => string;
  height?: number;
  max?: number;
}) {
  if (!data.length) return <div className="muted pad">데이터 없음</div>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid)" vertical={false} />
        <XAxis
          dataKey="time"
          tickFormatter={(t: number) => clock(t)}
          stroke="var(--ink-3)"
          fontSize={11}
          minTickGap={40}
        />
        <YAxis
          tickFormatter={(v: number) => format(v)}
          stroke="var(--ink-3)"
          fontSize={11}
          width={64}
          domain={[0, max ?? "auto"]}
        />
        <Tooltip
          labelFormatter={(t) => clock(Number(t))}
          formatter={(v) => format(Number(v))}
          contentStyle={{ background: "var(--win)", border: "1px solid var(--line-2)", borderRadius: 10, fontSize: 12 }}
          labelStyle={{ color: "var(--ink-3)" }}
          cursor={{ stroke: "var(--line-2)" }}
        />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={s.color}
            fill={s.color}
            fillOpacity={0.08}
            strokeWidth={1.6}
            isAnimationActive={false}
            dot={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
