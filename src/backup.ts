import type { BackupFile, BackupJob, Task } from "./api";

/** 마지막 성공 백업이 이만큼 지나면 경고 (매일 백업이 하루 빠져도 바로 울리지 않게 48시간). */
export const BACKUP_STALE_HOURS = 48;

/** 끝난 vzdump 작업 중 성공(OK)한 가장 최근 것. */
export function lastOkBackup(tasks?: Task[]): Task | undefined {
  return (tasks ?? [])
    .filter((t) => t.endtime && t.status === "OK")
    .sort((a, b) => (b.endtime ?? 0) - (a.endtime ?? 0))[0];
}

export function isStale(epoch: number | undefined, now = Date.now() / 1000): boolean {
  return !!epoch && now - epoch > BACKUP_STALE_HOURS * 3600;
}

/** 켜진 백업 일정 중 가장 가까운 다음 실행 시각. */
export function nextRun(jobs?: BackupJob[]): number | undefined {
  const next = (jobs ?? []).filter((j) => j.enabled !== 0 && j["next-run"]).map((j) => j["next-run"]!);
  return next.length ? Math.min(...next) : undefined;
}

/** 게스트별 가장 최근 백업 파일 시각. */
export function latestByGuest(files?: BackupFile[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const f of files ?? []) {
    if (f.vmid == null) continue;
    out.set(f.vmid, Math.max(out.get(f.vmid) ?? 0, f.ctime));
  }
  return out;
}

/** 상태 판단에 쓸 경고 문장. 기록이 아예 없으면 판단하지 않습니다(새 서버·권한 문제와 구분 불가). */
export function backupWarning(tasks?: Task[], now = Date.now() / 1000): string | undefined {
  const ok = lastOkBackup(tasks);
  if (!ok || !isStale(ok.endtime, now)) return undefined;
  const days = Math.floor((now - ok.endtime!) / 86400);
  return `마지막 성공 백업이 ${days}일 전입니다`;
}
