const GiB = 1024 ** 3;

export function bytes(n?: number, digits = 1): string {
  if (n == null || Number.isNaN(n)) return "–";
  if (n >= 1024 ** 4) return `${(n / 1024 ** 4).toFixed(digits)} TB`;
  if (n >= GiB) return `${(n / GiB).toFixed(digits)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

export function rate(n?: number): string {
  if (n == null) return "–";
  return `${bytes(n)}/s`;
}

export function pct(fraction?: number, digits = 0): string {
  if (fraction == null || Number.isNaN(fraction)) return "–";
  return `${(fraction * 100).toFixed(digits)}%`;
}

export function ratio(used?: number, total?: number): number | undefined {
  if (!used || !total) return used === 0 && total ? 0 : undefined;
  return used / total;
}

export function uptime(sec?: number): string {
  if (!sec) return "–";
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}일 ${h}시간`;
  if (h > 0) return `${h}시간 ${m}분`;
  return `${m}분`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function dateTime(epoch?: number): string {
  if (!epoch) return "–";
  const d = new Date(epoch * 1000);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function clock(epoch: number): string {
  const d = new Date(epoch * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function duration(start?: number, end?: number): string {
  if (!start || !end) return "–";
  const s = end - start;
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}분 ${s % 60}초` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

/** 사용률에 따른 상태 단계: ok < 70% ≤ warn < 85% ≤ bad */
export function level(fraction?: number, warn = 0.7, bad = 0.85): "ok" | "warn" | "bad" {
  if (fraction == null) return "ok";
  if (fraction >= bad) return "bad";
  if (fraction >= warn) return "warn";
  return "ok";
}

/** 지금 기준 상대 시간. 지난 일은 "3시간 전", 앞으로는 "2일 뒤". */
export function relative(epoch?: number, now = Date.now() / 1000): string {
  if (!epoch) return "–";
  const s = Math.round(epoch - now);
  const a = Math.abs(s);
  const suffix = s < 0 ? "전" : "뒤";
  if (a < 60) return s < 0 ? "방금" : "곧";
  if (a < 3600) return `${Math.floor(a / 60)}분 ${suffix}`;
  if (a < 86400) return `${Math.floor(a / 3600)}시간 ${suffix}`;
  return `${Math.floor(a / 86400)}일 ${suffix}`;
}
