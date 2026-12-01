import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { pveGet } from "../api";
import { useStorage } from "../data";
import { bytes, dateTime } from "../format";
import { Icon } from "../icons";
import { Card, ErrorBox, Loading } from "../ui";

/**
 * 이미지: 서버 저장소의 ISO · 컨테이너 템플릿 · 디스크 이미지를 보고, 필요한 것을 더 넣습니다.
 * 넣는 방법은 Mac 파일 올리기 · URL로 받기 · 공식 컨테이너 템플릿 받기 세 가지.
 */
type Kind = "iso" | "vztmpl" | "import";

const KIND_LABEL: Record<Kind, string> = { iso: "ISO", vztmpl: "컨테이너 템플릿", import: "디스크 이미지" };
const KIND_EXT: Record<Kind, string[]> = {
  iso: ["iso", "img"],
  vztmpl: ["tar.gz", "tar.xz", "tar.zst"],
  import: ["ova", "qcow2", "vmdk", "raw"],
};
const KINDS = Object.keys(KIND_LABEL) as Kind[];

type Volume = { volid: string; content: string; size: number; ctime?: number; format?: string };
type Aplinfo = { template: string; package: string; headline?: string; os?: string; version?: string; section?: string };
type TaskStatus = { status: "running" | "stopped"; exitstatus?: string };

type Job = {
  id: string;
  label: string;
  phase: "upload" | "task" | "done" | "error";
  sent?: number;
  total?: number;
  upid?: string;
  message?: string;
};

function kindOf(name: string): Kind | undefined {
  const n = name.toLowerCase();
  return KINDS.find((k) => KIND_EXT[k].some((e) => n.endsWith(`.${e}`)));
}

function useImageStores() {
  const storage = useStorage();
  const stores = (storage.data ?? []).filter((s) => s.active && s.enabled !== 0);
  const supports = (kind: Kind) => stores.filter((s) => s.content.split(",").includes(kind)).map((s) => s.storage);
  return { storage, stores, supports };
}

export function ImagesPage() {
  const qc = useQueryClient();
  const { storage, stores, supports } = useImageStores();
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [adding, setAdding] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);

  const imageStores = stores.filter((s) => KINDS.some((k) => s.content.split(",").includes(k)));
  const contents = useQueries({
    queries: imageStores.map((s) => ({
      queryKey: ["content", s.storage],
      queryFn: () => pveGet<Volume[]>(`/nodes/{node}/storage/${s.storage}/content`),
      refetchInterval: 60_000,
    })),
  });

  const volumes = useMemo(
    () =>
      contents
        .flatMap((q, i) => (q.data ?? []).map((v) => ({ ...v, storage: imageStores[i]?.storage ?? "" })))
        .filter((v) => (KINDS as string[]).includes(v.content))
        .sort((a, b) => (b.ctime ?? 0) - (a.ctime ?? 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [contents.map((q) => q.dataUpdatedAt).join(",")],
  );
  const shown = volumes.filter((v) => filter === "all" || v.content === filter);
  const contentError = contents.find((q) => q.error)?.error;

  // 업로드 진행률 (Rust가 보내는 이벤트)
  useEffect(() => {
    const un = listen<{ id: string; sent: number; total: number }>("upload-progress", (e) =>
      setJobs((js) => js.map((j) => (j.id === e.payload.id ? { ...j, sent: e.payload.sent, total: e.payload.total } : j))),
    );
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // 서버 작업(복사·내려받기) 끝날 때까지 2초마다 확인
  const running = jobs.filter((j) => j.phase === "task" && j.upid);
  useEffect(() => {
    if (!running.length) return;
    const t = setInterval(async () => {
      for (const j of running) {
        try {
          const st = await pveGet<TaskStatus>(`/nodes/{node}/tasks/${encodeURIComponent(j.upid!)}/status`);
          if (st.status === "stopped") {
            const ok = st.exitstatus === "OK";
            setJobs((js) => js.map((x) => (x.id === j.id ? { ...x, phase: ok ? "done" : "error", message: ok ? "완료" : st.exitstatus } : x)));
            void qc.invalidateQueries({ queryKey: ["content"] });
          }
        } catch {
          /* 일시적 오류는 다음 확인에서 다시 */
        }
      }
    }, 2000);
    return () => clearInterval(t);
  }, [running.map((j) => j.id).join(","), qc]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async (label: string, run: (id: string) => Promise<string>, upload: boolean) => {
    const id = Math.random().toString(36).slice(2, 10);
    setJobs((js) => [{ id, label, phase: upload ? "upload" : "task" }, ...js]);
    setAdding(false);
    try {
      const upid = await run(id);
      setJobs((js) => js.map((j) => (j.id === id ? { ...j, phase: "task", upid } : j)));
    } catch (e) {
      setJobs((js) => js.map((j) => (j.id === id ? { ...j, phase: "error", message: String(e) } : j)));
    }
  };

  if (storage.error && !storage.data) return <ErrorBox error={storage.error} />;
  if (!storage.data) return <Loading />;

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="seg">
          <button className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
            전체 {volumes.length}
          </button>
          {KINDS.map((k) => (
            <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
              {KIND_LABEL[k]} {volumes.filter((v) => v.content === k).length}
            </button>
          ))}
        </div>
        <button className="primary" onClick={() => setAdding(true)}>
          <Icon.plus /> 이미지 추가
        </button>
      </div>

      {jobs.length > 0 && (
        <Card title="추가 작업" extra={<button className="link-btn" onClick={() => setJobs((js) => js.filter((j) => j.phase === "upload" || j.phase === "task"))}>끝난 것 지우기</button>}>
          <div className="jobs">
            {jobs.map((j) => (
              <JobRow key={j.id} job={j} />
            ))}
          </div>
        </Card>
      )}

      <Card title="저장소의 이미지">
        {contentError ? (
          <ErrorBox error={contentError} />
        ) : contents.some((q) => q.isLoading) ? (
          <Loading />
        ) : shown.length === 0 ? (
          <div className="chart-empty">이미지가 없습니다. “이미지 추가”로 넣어 보세요.</div>
        ) : (
          <table className="table compact">
            <thead>
              <tr>
                <th>이름</th>
                <th>종류</th>
                <th>저장소</th>
                <th className="r">크기</th>
                <th className="r">날짜</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.volid}>
                  <td className="mono">{v.volid.split(":").slice(1).join(":").replace(/^(iso|vztmpl|import)\//, "")}</td>
                  <td>
                    <span className="kind">{KIND_LABEL[v.content as Kind]}</span>
                  </td>
                  <td className="mono">{v.storage}</td>
                  <td className="r mono">{bytes(v.size)}</td>
                  <td className="r mono nowrap">{dateTime(v.ctime)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {supports("import").length === 0 && (
        <p className="muted small hint">
          디스크 이미지(.qcow2 · .vmdk · .ova)를 넣으려면 저장소에 ‘가져오기(import)’ 용도를 켜야 합니다. 서버에서{" "}
          <code>pvesm set hdd --content &lt;지금 용도&gt;,import</code> 로 켤 수 있습니다.
        </p>
      )}

      {adding && <AddImage supports={supports} onCancel={() => setAdding(false)} onStart={start} />}
    </div>
  );
}

function JobRow({ job }: { job: Job }) {
  const f = job.total ? (job.sent ?? 0) / job.total : undefined;
  const text =
    job.phase === "upload"
      ? f != null
        ? `올리는 중 ${Math.floor(f * 100)}% · ${bytes(job.sent)} / ${bytes(job.total)}`
        : "올리기 준비 중"
      : job.phase === "task"
        ? "서버에서 처리하는 중"
        : job.phase === "done"
          ? "완료"
          : (job.message ?? "실패");
  return (
    <div className={`job j-${job.phase}`}>
      <div className="job-top">
        <span className="job-name mono">{job.label}</span>
        <span className="job-state">{text}</span>
      </div>
      <div className={`bar thin ${job.phase === "error" ? "lv-bad" : ""}`}>
        <i
          className={job.phase === "task" ? "indeterminate" : ""}
          style={{ width: job.phase === "upload" ? `${(f ?? 0) * 100}%` : job.phase === "task" ? "30%" : "100%" }}
        />
      </div>
    </div>
  );
}

type Starter = (label: string, run: (id: string) => Promise<string>, upload: boolean) => void;

function AddImage({ supports, onCancel, onStart }: { supports: (k: Kind) => string[]; onCancel: () => void; onStart: Starter }) {
  const [tab, setTab] = useState<"file" | "url" | "template">("file");
  return (
    <div className="modal-back" onClick={onCancel}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <h3>이미지 추가</h3>
        <div className="seg">
          <button className={tab === "file" ? "on" : ""} onClick={() => setTab("file")}>
            Mac에서 올리기
          </button>
          <button className={tab === "url" ? "on" : ""} onClick={() => setTab("url")}>
            URL로 받기
          </button>
          <button className={tab === "template" ? "on" : ""} onClick={() => setTab("template")}>
            컨테이너 템플릿
          </button>
        </div>
        {tab === "file" && <FromFile supports={supports} onCancel={onCancel} onStart={onStart} />}
        {tab === "url" && <FromUrl supports={supports} onCancel={onCancel} onStart={onStart} />}
        {tab === "template" && <FromTemplate supports={supports} onCancel={onCancel} onStart={onStart} />}
      </div>
    </div>
  );
}

function StoragePick({ list, value, onChange }: { list: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <label>
      넣을 저장소
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={!list.length}>
        {list.length === 0 && <option value="">이 종류를 받는 저장소가 없음</option>}
        {list.map((s) => (
          <option key={s} value={s}>
            {s}
            {s === "hdd" ? " (HDD · 추천)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

const preferHdd = (list: string[]) => (list.includes("hdd") ? "hdd" : (list[0] ?? ""));

function FromFile({ supports, onCancel, onStart }: { supports: (k: Kind) => string[]; onCancel: () => void; onStart: Starter }) {
  const [path, setPath] = useState("");
  const name = path.split("/").pop() ?? "";
  const kind = kindOf(name);
  const list = kind ? supports(kind) : [];
  const [storage, setStorage] = useState("");
  const target = list.includes(storage) ? storage : preferHdd(list);

  const pick = async () => {
    const p = await openFile({
      multiple: false,
      directory: false,
      filters: [{ name: "가상환경 이미지", extensions: ["iso", "img", "gz", "xz", "zst", "ova", "qcow2", "vmdk", "raw"] }],
    });
    if (typeof p === "string") setPath(p);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!kind || !target) return;
    onStart(name, (id) => invoke<string>("image_upload", { id, storage: target, content: kind, path }), true);
  };

  return (
    <form className="modal-form" onSubmit={submit}>
      <div className="file-pick">
        <button type="button" onClick={pick}>
          파일 선택
        </button>
        <span className={`mono small ${path ? "" : "muted"}`}>{path || "ISO · 템플릿(.tar.zst 등) · 디스크(.qcow2 · .vmdk · .ova)"}</span>
      </div>
      {path && !kind && <span className="field-err">지원하지 않는 형식입니다.</span>}
      {kind && (
        <>
          <div className="field-row">
            <span>종류</span>
            <span className="kind">{KIND_LABEL[kind]}</span>
          </div>
          <StoragePick list={list} value={target} onChange={setStorage} />
        </>
      )}
      <p className="muted small">큰 파일은 Mac과 서버가 같은 유선망일 때 빠릅니다 (1GB에 약 10초). 올리는 동안 창을 닫아도 계속됩니다.</p>
      <div className="modal-actions">
        <button type="button" onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="primary" disabled={!kind || !target}>
          올리기
        </button>
      </div>
    </form>
  );
}

function FromUrl({ supports, onCancel, onStart }: { supports: (k: Kind) => string[]; onCancel: () => void; onStart: Starter }) {
  const [url, setUrl] = useState("");
  const [filename, setFilename] = useState("");
  const [checksum, setChecksum] = useState("");
  const [storage, setStorage] = useState("");
  const guessed = (() => {
    try {
      return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    } catch {
      return "";
    }
  })();
  const name = filename || guessed;
  const kind = kindOf(name);
  const list = kind ? supports(kind) : [];
  const target = list.includes(storage) ? storage : preferHdd(list);
  const urlOk = /^https?:\/\/\S+$/.test(url.trim());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!urlOk || !kind || !target) return;
    onStart(name, () => invoke<string>("image_download_url", { storage: target, content: kind, url: url.trim(), filename: name, checksum: checksum || null }), false);
  };

  return (
    <form className="modal-form" onSubmit={submit}>
      <label>
        받을 주소
        <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://releases.ubuntu.com/…/ubuntu-24.04.3-live-server-amd64.iso" />
      </label>
      <label>
        저장할 파일 이름
        <input value={filename} onChange={(e) => setFilename(e.target.value)} placeholder={guessed || "주소에서 자동으로 정합니다"} />
      </label>
      {name && !kind && <span className="field-err">ISO · 템플릿 · 디스크 이미지 확장자가 아닙니다.</span>}
      {kind && (
        <>
          <div className="field-row">
            <span>종류</span>
            <span className="kind">{KIND_LABEL[kind]}</span>
          </div>
          <StoragePick list={list} value={target} onChange={setStorage} />
        </>
      )}
      <label>
        체크섬 (선택 · 권장)
        <input value={checksum} onChange={(e) => setChecksum(e.target.value)} placeholder="배포처의 SHA256 값 — 받은 파일이 맞는지 서버가 확인합니다" />
      </label>
      <p className="muted small">서버가 직접 인터넷에서 받습니다. 서버가 내부망으로 옮겨지면 이 방법은 쓸 수 없습니다.</p>
      <div className="modal-actions">
        <button type="button" onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="primary" disabled={!urlOk || !kind || !target}>
          받기
        </button>
      </div>
    </form>
  );
}

function FromTemplate({ supports, onCancel, onStart }: { supports: (k: Kind) => string[]; onCancel: () => void; onStart: Starter }) {
  const apl = useQuery({ queryKey: ["aplinfo"], queryFn: () => pveGet<Aplinfo[]>("/nodes/{node}/aplinfo"), staleTime: 600_000 });
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string>();
  const list = supports("vztmpl");
  const [storage, setStorage] = useState("");
  const target = list.includes(storage) ? storage : preferHdd(list);

  const items = (apl.data ?? [])
    .filter((a) => a.section === "system" || !a.section)
    .filter((a) => !q || `${a.template} ${a.headline ?? ""}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.template.localeCompare(b.template));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!sel || !target) return;
    onStart(sel, () => invoke<string>("template_download", { storage: target, template: sel }), false);
  };

  return (
    <form className="modal-form" onSubmit={submit}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="검색 · 예) debian, ubuntu, alpine" />
      <div className="tpl-list">
        {apl.error ? (
          <ErrorBox error={apl.error} />
        ) : !apl.data ? (
          <Loading />
        ) : (
          items.map((a) => (
            <button type="button" key={a.template} className={`tpl ${sel === a.template ? "on" : ""}`} onClick={() => setSel(a.template)}>
              <span className="mono">{a.template}</span>
              <span className="muted small">{a.headline}</span>
            </button>
          ))
        )}
      </div>
      <StoragePick list={list} value={target} onChange={setStorage} />
      <div className="modal-actions">
        <button type="button" onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="primary" disabled={!sel || !target}>
          받기
        </button>
      </div>
    </form>
  );
}
