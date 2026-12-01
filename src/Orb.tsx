import { useEffect, useRef } from "react";

/**
 * 점으로 된 고리(토러스). Friday의 점 구체 렌더러를 바탕으로 모양만 바꾼 것.
 * 고리가 제 축으로 돌아 점들이 고리를 따라 흐르고, 비스듬히 기울어 보입니다.
 * 하나의 공유 상태를 여러 캔버스(바탕화면·메뉴바·창)가 같이 그립니다.
 */
export type OrbState = "ok" | "warn" | "down" | "loading";

export const ORB_RGB: Record<OrbState, [number, number, number]> = {
  ok: [255, 150, 80],
  loading: [255, 196, 150],
  warn: [242, 209, 92],
  down: [255, 107, 107],
};
const STATES: Record<OrbState, { amp: number; speed: number }> = {
  ok: { amp: 0.035, speed: 0.0022 },
  loading: { amp: 0.15, speed: 0.011 },
  warn: { amp: 0.05, speed: 0.002 },
  down: { amp: 0.012, speed: 0.0006 },
};

const N = 1700;
const SHAPE = new Float32Array(N * 3);
const SCATTER = new Float32Array(N * 3);
const GA = Math.PI * (3 - Math.sqrt(5));
for (let i = 0; i < N; i++) {
  // 고리 중심 반지름 0.72 + 관 반지름 0.28 → 바깥 지름이 구체와 같은 1.0
  const u = (2 * Math.PI * (i + 0.5)) / N;
  const v = (i * GA) % (2 * Math.PI);
  const ring = 0.72 + 0.28 * Math.cos(v);
  SHAPE.set([ring * Math.cos(u), 0.28 * Math.sin(v), ring * Math.sin(u)], i * 3);
  const d = 2.2 + Math.random() * 3.5;
  const th = Math.random() * Math.PI * 2;
  const ph = Math.acos(2 * Math.random() - 1);
  SCATTER.set([d * Math.sin(ph) * Math.cos(th), d * Math.cos(ph) * 0.7, d * Math.sin(ph) * Math.sin(th)], i * 3);
}

const orb = {
  state: "loading" as OrbState,
  rot: 0,
  amp: 0.15,
  speed: 0.011,
  rgb: [...ORB_RGB.loading] as number[],
  assembleStart: -1,
  assembleMs: 1,
  lastStep: -1,
};

/* ── 위성: 가상환경마다 고리 둘레를 도는 작은 점 무리 ───────────────── */

export type Satellite = { id: number; name: string; on: boolean; load: number };
/** 화면 좌표 (클릭·마우스 올리기용). 바탕화면 캔버스가 프레임마다 갱신합니다. */
export const satPos: { id: number; x: number; y: number; r: number }[] = [];

let sats: Satellite[] = [];
const satAngle = new Map<number, number>();
export function setSatellites(list: Satellite[]) {
  sats = list;
  list.forEach((s, i) => {
    if (!satAngle.has(s.id)) satAngle.set(s.id, (2 * Math.PI * i) / Math.max(1, list.length));
  });
}

const SAT_N = 70;
const SAT = new Float32Array(SAT_N * 3);
for (let i = 0; i < SAT_N; i++) {
  const y = 1 - (2 * (i + 0.5)) / SAT_N;
  const r = Math.sqrt(1 - y * y);
  const p = i * GA;
  SAT.set([Math.cos(p) * r, y, Math.sin(p) * r], i * 3);
}

function drawSatellites(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, ts: number, alpha: number) {
  satPos.length = 0;
  if (!sats.length) return;
  const t = motionT(ts);
  const tilt = 1.02 + Math.sin(t * 0.3) * 0.06;
  const cosX = Math.cos(tilt);
  const sinX = Math.sin(tilt);
  const reduce = reduceMotion();
  for (const s of sats) {
    // 켜진 가상환경은 CPU를 많이 쓸수록 빨리, 꺼진 것은 거의 멈춰서 돕니다.
    const speed = s.on ? 0.0025 + Math.min(1, s.load) * 0.02 : 0.0004;
    const ang = (satAngle.get(s.id) ?? 0) + (reduce ? 0 : speed);
    satAngle.set(s.id, ang);
    const orbit = 1.42;
    const bob = Math.sin(t * 0.8 + s.id) * 0.06;
    const x0 = Math.cos(ang) * orbit;
    const z0 = Math.sin(ang) * orbit;
    const y2c = bob * cosX - z0 * sinX;
    const z2c = bob * sinX + z0 * cosX;
    const pc = 2.8 / (2.8 - Math.max(-2, Math.min(2.2, z2c)));
    const sx = cx + x0 * R * pc;
    const sy = cy + y2c * R * pc;
    const sr = R * 0.085 * pc;
    satPos.push({ id: s.id, x: sx, y: sy, r: sr * 1.8 });
    const [r, g, b] = s.on ? ORB_RGB.ok : ORB_RGB.down;
    const depthC = Math.max(0, Math.min(1, (z2c + 1.5) / 3));
    const spin = t * (s.on ? 0.9 : 0.2) + s.id;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    for (let i = 0; i < SAT_N; i++) {
      const k = i * 3;
      const lx = SAT[k] * cs + SAT[k + 2] * sn;
      const lz = -SAT[k] * sn + SAT[k + 2] * cs;
      const d = Math.max(0, Math.min(1, (lz + 1) / 2));
      const size = (0.8 + d * 1.2) * (0.7 + depthC * 0.5);
      ctx.fillStyle = `rgba(${r},${g},${b},${(0.2 + d * 0.8) * (0.45 + depthC * 0.55) * (s.on ? 1 : 0.7) * alpha})`;
      ctx.fillRect(sx + lx * sr - size / 2, sy + SAT[k + 1] * sr - size / 2, size, size);
    }
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
/**
 * macOS "동작 줄이기". 켜져 있으면 회전·출렁임·위성 움직임을 멈추고(시간 고정),
 * 색·위치 변화는 바로 바꾸며, 다시 그리기도 초당 4번으로 줄입니다. 설정을 바꾸면 바로 반영됩니다.
 */
const motionQuery = matchMedia("(prefers-reduced-motion: reduce)");
let reduced = motionQuery.matches;
motionQuery.addEventListener("change", (e) => (reduced = e.matches));
const reduceMotion = () => reduced;
/** 애니메이션 시간(초). 동작 줄이기면 0에 고정해 모양이 멈춥니다. */
const motionT = (ts: number) => (reduced ? 0 : ts / 1000);
const REDUCED_FRAME_MS = 250;

export function setOrbState(s: OrbState) {
  orb.state = s;
}
export function assemble(ms = 1800) {
  orb.assembleStart = reduceMotion() ? -1 : performance.now();
  orb.assembleMs = ms;
}

/** 같은 프레임에 여러 캔버스가 불러도 한 번만 진행합니다. */
function step(ts: number) {
  if (ts === orb.lastStep) return;
  orb.lastStep = ts;
  const S = STATES[orb.state];
  const k = reduced ? 1 : 0;
  orb.amp = lerp(orb.amp, S.amp, k || 0.08);
  orb.speed = lerp(orb.speed, S.speed, k || 0.05);
  orb.rgb = orb.rgb.map((c, i) => lerp(c, ORB_RGB[orb.state][i], k || 0.06));
  if (!reduceMotion()) orb.rot += orb.speed;
}

function draw(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  R: number,
  ts: number,
  { dot = 1, halo = false, alpha = 1 }: { dot?: number; halo?: boolean; alpha?: number } = {},
) {
  const t = motionT(ts);
  const [r, g, b] = orb.rgb.map(Math.round);
  const asm = orb.assembleStart < 0 ? 1 : easeOut(Math.min(1, (ts - orb.assembleStart) / orb.assembleMs));
  if (halo) {
    const hg = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.4);
    hg.addColorStop(0, `rgba(${r},${g},${b},${(0.09 + orb.amp * 0.45) * asm * alpha})`);
    hg.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const cosY = Math.cos(orb.rot);
  const sinY = Math.sin(orb.rot);
  const tilt = 1.02 + Math.sin(t * 0.3) * 0.06;
  const cosX = Math.cos(tilt);
  const sinX = Math.sin(tilt);
  const B = 8;
  const paths = Array.from({ length: B }, () => new Path2D());
  for (let i = 0; i < N; i++) {
    const k = i * 3;
    let x0 = SHAPE[k];
    let y0 = SHAPE[k + 1];
    let z0 = SHAPE[k + 2];
    const d = 1 + orb.amp * 1.4 * Math.sin(3.1 * x0 + t * 1.7) * Math.cos(4.3 * y0 - t * 1.2) * Math.sin(2.7 * z0 + t);
    x0 *= d;
    y0 *= d;
    z0 *= d;
    if (asm < 1) {
      x0 = lerp(SCATTER[k], x0, asm);
      y0 = lerp(SCATTER[k + 1], y0, asm);
      z0 = lerp(SCATTER[k + 2], z0, asm);
    }
    const x1 = x0 * cosY + z0 * sinY;
    const z1 = -x0 * sinY + z0 * cosY;
    const y2 = y0 * cosX - z1 * sinX;
    const z2 = y0 * sinX + z1 * cosX;
    const p = 2.8 / (2.8 - Math.max(-2, Math.min(2.2, z2)));
    const depth = Math.max(0, Math.min(1, (z2 + 1) / 2));
    const s = (0.6 + depth * 1.5) * dot;
    paths[Math.min(B - 1, (depth * B) | 0)].rect(cx + x1 * R * p - s / 2, cy + y2 * R * p - s / 2, s, s);
  }
  for (let k = 0; k < B; k++) {
    ctx.fillStyle = `rgba(${r},${g},${b},${(0.07 + ((k + 0.5) / B) ** 1.6 * 0.93) * (0.35 + 0.65 * asm) * alpha})`;
    ctx.fill(paths[k]);
  }
}

function useCanvasLoop(render: (ctx: CanvasRenderingContext2D, c: HTMLCanvasElement, ts: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fn = useRef(render);
  fn.current = render;
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    let raf = 0;
    let last = -Infinity;
    const frame = (ts: number) => {
      if (!reduced || ts - last >= REDUCED_FRAME_MS) {
        last = ts;
        step(ts);
        fn.current(ctx, c, ts);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return ref;
}

/** 작업표시줄·위젯용 작은 구체. */
export function MiniOrb({ size = 22, dot = 0.7 }: { size?: number; dot?: number }) {
  const ref = useCanvasLoop((ctx, c, ts) => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== size * dpr) {
      c.width = size * dpr;
      c.height = size * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    draw(ctx, size / 2, size / 2, size * 0.36, ts, { dot });
  });
  return <canvas ref={ref} style={{ width: size, height: size, display: "block", flex: "none" }} aria-hidden />;
}

/** 바탕화면 전체 캔버스. 목표 위치·크기로 부드럽게 이동합니다. */
export function OrbWallpaper({ target }: { target: { x: number; y: number; r: number; alpha: number } }) {
  const cur = useRef({ ...target });
  const tgt = useRef(target);
  tgt.current = target;
  const ref = useCanvasLoop((ctx, c, ts) => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const W = innerWidth;
    const H = innerHeight;
    if (c.width !== W * dpr || c.height !== H * dpr) {
      c.width = W * dpr;
      c.height = H * dpr;
    }
    const t = tgt.current;
    const k = reduced ? 1 : 0.06;
    const p = cur.current;
    p.x += (t.x - p.x) * k;
    p.y += (t.y - p.y) * k;
    p.r += (t.r - p.r) * k;
    p.alpha += (t.alpha - p.alpha) * k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    draw(ctx, p.x, p.y, p.r, ts, { halo: true, alpha: p.alpha });
    drawSatellites(ctx, p.x, p.y, p.r, ts, p.alpha);
  });
  return <canvas ref={ref} className="wall" aria-hidden />;
}
