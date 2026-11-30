import { guestsOf, STORAGE_LABEL, useResources, useStorage } from "../data";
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

const CONTENT: Record<string, string> = {
  images: "VM 디스크",
  rootdir: "컨테이너",
  backup: "백업",
  iso: "ISO",
  vztmpl: "컨테이너 템플릿",
  snippets: "스니펫",
  import: "가져오기",
};
