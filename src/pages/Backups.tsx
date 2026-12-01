import { useQuery } from "@tanstack/react-query";
import { pveGet, type BackupFile, type BackupJob } from "../api";
import { BACKUP_STALE_HOURS, backupWarning, isStale, lastOkBackup, latestByGuest, nextRun } from "../backup";
import { bytes, dateTime, duration, relative } from "../format";
import { guestsOf, useBackupTasks, useResources } from "../data";
import { Card, ErrorBox, Loading, TaskResult } from "../ui";

const BACKUP_STORAGE = "hdd";

export function Backups() {
  const jobs = useQuery({ queryKey: ["backup-jobs"], queryFn: () => pveGet<BackupJob[]>("/cluster/backup") });
  const tasks = useBackupTasks();
  const files = useQuery({
    queryKey: ["backup-files"],
    queryFn: () => pveGet<BackupFile[]>(`/nodes/{node}/storage/${BACKUP_STORAGE}/content?content=backup`),
    refetchInterval: 120_000,
  });
  const res = useResources();
  const names = new Map(guestsOf(res.data).map((g) => [g.vmid, g.name]));

  const byGuest = new Map<number, BackupFile[]>();
  for (const f of files.data ?? []) {
    if (f.vmid == null) continue;
    byGuest.set(f.vmid, [...(byGuest.get(f.vmid) ?? []), f]);
  }
  const guestIds = [...byGuest.keys()].sort((a, b) => a - b);
  const noBackup = guestsOf(res.data).filter((g) => g.vmid != null && !byGuest.has(g.vmid));
  const latest = latestByGuest(files.data);
  const lastOk = lastOkBackup(tasks.data);
  const next = nextRun(jobs.data);
  const gap = backupWarning(tasks.data);

  return (
    <div className="grid">
      <div className="backup-summary">
        <div className={`bs-item ${gap ? "bad" : ""}`}>
          <span className="bs-label">마지막 성공 백업</span>
          <strong>{lastOk ? relative(lastOk.endtime) : tasks.data ? "기록 없음" : "–"}</strong>
          <span className="muted small mono">{dateTime(lastOk?.endtime)}</span>
        </div>
        <div className="bs-item">
          <span className="bs-label">다음 실행</span>
          <strong>{next ? relative(next) : jobs.data ? "일정 없음" : "–"}</strong>
          <span className="muted small mono">{dateTime(next)}</span>
        </div>
        {gap && (
          <p className="bs-warn">
            {gap}. 서버가 꺼져 있었거나 백업 작업이 실패했는지 확인하세요. (기준 {BACKUP_STALE_HOURS}시간)
          </p>
        )}
      </div>

      <Card title="백업 일정">
        {jobs.error ? (
          <ErrorBox error={jobs.error} />
        ) : !jobs.data ? (
          <Loading />
        ) : jobs.data.length === 0 ? (
          <div className="muted pad">등록된 백업 일정 없음</div>
        ) : (
          <table className="table compact">
            <thead>
              <tr>
                <th>일정</th>
                <th>대상</th>
                <th>저장소</th>
                <th>방식</th>
                <th>다음 실행</th>
              </tr>
            </thead>
            <tbody>
              {jobs.data.map((j) => (
                <tr key={j.id} className={j.enabled === 0 ? "off" : ""}>
                  <td className="mono">{j.schedule ?? j.starttime}</td>
                  <td>{j.all ? "전체" : j.vmid}</td>
                  <td className="mono">{j.storage}</td>
                  <td>
                    {j.mode} · {j.compress}
                  </td>
                  <td className="mono">{dateTime(j["next-run"])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="최근 백업 작업">
        {tasks.error && !tasks.data ? (
          <ErrorBox error={tasks.error} />
        ) : !tasks.data ? (
          <Loading />
        ) : tasks.data.length === 0 ? (
          <div className="muted pad">백업 작업 기록 없음</div>
        ) : (
          <table className="table compact">
            <thead>
              <tr>
                <th>시작</th>
                <th>대상</th>
                <th>결과</th>
                <th className="r">걸린 시간</th>
                <th>실행</th>
              </tr>
            </thead>
            <tbody>
              {tasks.data.map((t) => (
                <tr key={t.upid}>
                  <td className="mono nowrap">{dateTime(t.starttime)}</td>
                  <td className="mono">{t.id || "전체"}</td>
                  <td>
                    <TaskResult status={t.status} running={!t.endtime} />
                  </td>
                  <td className="r mono">{duration(t.starttime, t.endtime)}</td>
                  <td className="muted">{t.user}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <div className="span-all">
        <Card title={`백업 파일 · ${BACKUP_STORAGE}`}>
          {files.error ? (
            <ErrorBox error={files.error} />
          ) : !files.data ? (
            <Loading />
          ) : (
            <>
              {noBackup.length > 0 && (
                <div className="warnline">
                  백업 파일이 없는 게스트: {noBackup.map((g) => `${g.vmid} ${g.name}`).join(", ")}
                </div>
              )}
              <table className="table compact">
                <thead>
                  <tr>
                    <th>게스트</th>
                    <th className="r">개수</th>
                    <th>가장 최근</th>
                    <th className="r">최근 크기</th>
                    <th className="r">합계</th>
                  </tr>
                </thead>
                <tbody>
                  {guestIds.map((id) => {
                    const list = (byGuest.get(id) ?? []).sort((a, b) => b.ctime - a.ctime);
                    const total = list.reduce((s, f) => s + f.size, 0);
                    return (
                      <tr key={id}>
                        <td>
                          <span className="mono">{id}</span> {names.get(id) ?? ""}
                        </td>
                        <td className="r mono">{list.length}</td>
                        <td className={`mono ${isStale(latest.get(id)) ? "stale" : ""}`}>
                          {dateTime(list[0]?.ctime)} <span className="muted">· {relative(list[0]?.ctime)}</span>
                        </td>
                        <td className="r mono">{bytes(list[0]?.size)}</td>
                        <td className="r mono">{bytes(total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
