import { guestsOf, STORAGE_LABEL, useDisks, useResources, useStorage } from "../data";
import { DISK_KIND, diskHealth } from "../disks";
import { bytes, ratio } from "../format";
import { Card, ErrorBox, Loading, Meter } from "../ui";

export function StoragePage() {
  const storage = useStorage();
  const res = useResources();

  if (storage.error) return <ErrorBox error={storage.error} />;
  if (!storage.data) return <Loading />;

  const stores = storage.data.filter((s) => s.enabled !== 0).sort((a, b) => a.storage.localeCompare(b.storage));
  const guests = guestsOf(res.data);

  return (
    <div className="stack">
      <div className="store-grid">
        {stores.map((s) => (
          <Card key={s.storage} title={`${s.storage} · ${STORAGE_LABEL[s.storage] ?? s.type}`} extra={<span className="kind">{s.type}</span>}>
            {s.active && s.total ? (
              <Meter
                label="사용"
                fraction={ratio(s.used, s.total)}
                detail={`${bytes(s.used)} 사용 · ${bytes(s.avail)} 남음 · 전체 ${bytes(s.total, 0)}`}
                warn={0.7}
                bad={0.8}
                note={s.type === "lvmthin" ? "thin 풀이 가득 차면 이 저장소의 모든 VM이 멈춥니다." : undefined}
              />
            ) : (
              <div className="muted">비활성</div>
            )}
            <div className="content-tags">
              {s.content.split(",").map((c) => (
                <span className="chip" key={c}>
                  {CONTENT[c] ?? c}
                </span>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <DisksCard />

      <Card title="가상환경별 디스크 (약속한 크기)">
        <table className="table compact">
          <thead>
            <tr>
              <th>게스트</th>
              <th className="r">디스크</th>
              <th className="r">비율</th>
            </tr>
          </thead>
          <tbody>
            {guests.map((g) => (
              <tr key={g.id}>
                <td>
                  <span className="mono">{g.vmid}</span> {g.name}
                </td>
                <td className="r mono">{bytes(g.maxdisk, 0)}</td>
                <td className="r">
                  <div className="inline-bar">
                    <i style={{ width: `${Math.min(100, ((g.maxdisk ?? 0) / Math.max(...guests.map((x) => x.maxdisk ?? 1))) * 100)}%` }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

const HEALTH_TEXT = { good: "정상", bad: "문제", unknown: "알 수 없음" } as const;

/** 서버의 물리 디스크와 SMART 상태. */
function DisksCard() {
  const disks = useDisks();
  return (
    <Card title="물리 디스크 · SMART" extra={<span className="muted small">10분마다 확인</span>}>
      {disks.error ? (
        <ErrorBox error={disks.error} />
      ) : !disks.data ? (
        <Loading />
      ) : disks.data.length === 0 ? (
        <div className="muted pad">디스크 정보 없음</div>
      ) : (
        <table className="table compact">
          <thead>
            <tr>
              <th>장치</th>
              <th>종류</th>
              <th>모델</th>
              <th className="r">크기</th>
              <th>쓰임새</th>
              <th>SMART</th>
              <th className="r" title="Proxmox 웹 UI의 Wearout 값 그대로 (SSD)">Wearout</th>
            </tr>
          </thead>
          <tbody>
            {[...disks.data]
              .sort((a, b) => a.devpath.localeCompare(b.devpath))
              .map((d) => {
                const h = diskHealth(d);
                return (
                  <tr key={d.devpath}>
                    <td className="mono">{d.devpath}</td>
                    <td>{DISK_KIND[d.type ?? ""] ?? d.type ?? "–"}</td>
                    <td className="ellipsis" title={d.serial ? `S/N ${d.serial}` : undefined}>
                      {d.model ?? "–"}
                    </td>
                    <td className="r mono">{bytes(d.size, 0)}</td>
                    <td className="muted">{d.used ?? "–"}</td>
                    <td>
                      <span className={`smart h-${h}`} title={d.health}>
                        {HEALTH_TEXT[h]}
                        {h === "bad" && d.health ? ` · ${d.health}` : ""}
                      </span>
                    </td>
                    <td className="r mono">{typeof d.wearout === "number" ? `${d.wearout}%` : "–"}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

const CONTENT: Record<string, string> = {
  images: "VM 디스크",
  rootdir: "컨테이너",
  backup: "백업",
  iso: "ISO",
  vztmpl: "컨테이너 템플릿",
  snippets: "스니펫",
  import: "가져오기",
};
