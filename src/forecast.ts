/** 저장소 rrd 한 점 (/nodes/{node}/storage/{storage}/rrddata). */
export type StoragePoint = { time: number; used?: number; total?: number };

export type Forecast =
  | { kind: "full"; days: number; perDay: number }
  | { kind: "steady"; perDay: number }
  | { kind: "full-now" };

/** 예측에 필요한 최소 기간. 이보다 짧으면 추세가 흔들려 보여 주지 않습니다. */
export const MIN_SPAN_DAYS = 7;
/** 하루 증가량이 전체의 이 비율보다 작으면 "늘지 않음"으로 봅니다 (30일에 0.3% 미만). */
const STEADY_PER_DAY = 0.0001;

/**
 * 최근 사용량 추세(최소제곱 직선)로 가득 찰 때까지 남은 일수를 구합니다.
 * 백업 정리처럼 중간에 줄었다 늘어도 기간 전체의 평균 추세를 봅니다.
 */
export function forecastFull(points: StoragePoint[]): Forecast | undefined {
  const pts = points.filter((p) => p.used != null && p.total);
  if (pts.length < 3) return undefined;
  const t0 = pts[0].time;
  const span = (pts[pts.length - 1].time - t0) / 86400;
  if (span < MIN_SPAN_DAYS) return undefined;

  const xs = pts.map((p) => (p.time - t0) / 86400);
  const ys = pts.map((p) => p.used!);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const perDay = den ? num / den : 0;
  const last = pts[pts.length - 1];
  const left = last.total! - last.used!;
  if (left <= 0) return { kind: "full-now" };
  if (perDay <= last.total! * STEADY_PER_DAY) return { kind: "steady", perDay };
  return { kind: "full", days: left / perDay, perDay };
}

/** 남은 일수에 따른 수준: 2주 안 bad, 두 달 안 warn. */
export function forecastLevel(f?: Forecast): "ok" | "warn" | "bad" {
  if (!f) return "ok";
  if (f.kind === "full-now") return "bad";
  if (f.kind === "steady") return "ok";
  return f.days < 14 ? "bad" : f.days < 60 ? "warn" : "ok";
}
