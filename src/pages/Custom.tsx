import { openUrl } from "@tauri-apps/plugin-opener";
import { useState, type FormEvent } from "react";
import {
  checkTarget,
  COLORS,
  EXAMPLES,
  isSafeUrl,
  newId,
  parseHostPort,
  useCheck,
  useCustomItems,
  useSaveCustom,
  type CustomItem,
} from "../custom";
import { guestsOf, useResources } from "../data";
import { Icon } from "../icons";
import { ErrorBox, Loading } from "../ui";

export function CustomPage() {
  const items = useCustomItems();
  const save = useSaveCustom();
  const [editing, setEditing] = useState<CustomItem | null>(null);

  if (items.error) return <ErrorBox error={items.error} />;
  if (!items.data) return <Loading />;
  const list = items.data;

  const upsert = (item: CustomItem) => {
    const exists = list.some((i) => i.id === item.id);
    save.mutate(exists ? list.map((i) => (i.id === item.id ? item : i)) : [...list, item]);
    setEditing(null);
  };
  const remove = (id: string) => {
    if (confirm("이 항목을 삭제할까요?")) save.mutate(list.filter((i) => i.id !== id));
  };
  const togglePin = (id: string) => save.mutate(list.map((i) => (i.id === id ? { ...i, pinned: !i.pinned } : i)));
  const addExamples = () => {
    const names = new Set(list.map((i) => i.name));
    save.mutate([...list, ...EXAMPLES.filter((e) => !names.has(e.name)).map((e) => ({ ...e, id: newId() }))]);
  };

  const groups = new Map<string, CustomItem[]>();
  for (const i of list) {
    const g = i.group?.trim() || "기타";
    groups.set(g, [...(groups.get(g) ?? []), i]);
  }

  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted small">
          자주 쓰는 주소, 점검할 포트, 메모를 직접 추가합니다. 이 Mac에만 저장되며 서버에 연결되지 않아도 동작합니다.
        </p>
        <div className="row">
          <button onClick={addExamples}>예시 추가</button>
          <button className="primary" onClick={() => setEditing({ id: newId(), name: "", pinned: true, color: COLORS[0] })}>
            <Icon.plus /> 항목 추가
          </button>
        </div>
      </div>

      {save.error && <ErrorBox error={save.error} />}

      {list.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">
            <Icon.custom />
          </div>
          <strong>아직 추가한 항목이 없습니다</strong>
          <p className="muted">
            “항목 추가”로 직접 만들거나, “예시 추가”로 서버 바로가기 예시(웹 UI, SSH 등)를 한 번에 넣어 보세요.
          </p>
        </div>
      ) : (
        [...groups.entries()].map(([group, items]) => (
          <section key={group}>
            <h4 className="group-title">
              {group} <span className="muted">{items.length}</span>
            </h4>
            <div className="custom-grid">
              {items.map((i) => (
                <CustomTile
                  key={i.id}
                  item={i}
                  actions={
                    <>
                      <button className={`icon-btn ${i.pinned ? "on" : ""}`} title="개요에 표시" onClick={() => togglePin(i.id)}>
                        <Icon.pin />
                      </button>
                      <button className="icon-btn" title="수정" onClick={() => setEditing(i)}>
                        <Icon.edit />
                      </button>
                      <button className="icon-btn danger" title="삭제" onClick={() => remove(i.id)}>
                        <Icon.trash />
                      </button>
                    </>
                  }
                />
              ))}
            </div>
          </section>
        ))
      )}

      {editing && <Editor item={editing} groups={[...groups.keys()]} onCancel={() => setEditing(null)} onSave={upsert} />}
    </div>
  );
}

/** 개요·게스트 상세에서도 같이 쓰는 타일. */
export function CustomTile({ item, actions }: { item: CustomItem; actions?: React.ReactNode }) {
  const check = useCheck(item);
  const target = checkTarget(item);
  const res = useResources();
  const guest = guestsOf(res.data).find((g) => g.vmid === item.guest);

  const state = !target ? "none" : check.isLoading ? "wait" : check.isError ? "down" : "up";
  const stateText = {
    none: "",
    wait: "확인 중",
    down: check.error ? String(check.error) : "응답 없음",
    up: `응답 ${check.data}ms`,
  }[state];

  return (
    <div className="ctile" style={{ "--tile": item.color ?? COLORS[0] } as React.CSSProperties}>
      <div className="ctile-top">
        <span className={`health h-${state}`} title={stateText} />
        <strong className="ctile-name">{item.name}</strong>
        <div className="ctile-actions">{actions}</div>
      </div>
      {(target || item.url) && (
        <div className="ctile-addr mono">{item.url ?? `${target?.host}:${target?.port}`}</div>
      )}
      {item.note && <div className="ctile-note">{item.note}</div>}
      <div className="ctile-foot">
        {state !== "none" && <span className={`muted small h-text-${state}`}>{stateText}</span>}
        {guest && (
          <span className="chip">
            {guest.vmid} {guest.name}
          </span>
        )}
        {isSafeUrl(item.url) && (
          <button className="link-btn" onClick={() => openUrl(item.url!)}>
            열기 <Icon.external />
          </button>
        )}
      </div>
    </div>
  );
}

function Editor({
  item,
  groups,
  onCancel,
  onSave,
}: {
  item: CustomItem;
  groups: string[];
  onCancel: () => void;
  onSave: (i: CustomItem) => void;
}) {
  const [f, setF] = useState<CustomItem>(item);
  const res = useResources();
  const guests = guestsOf(res.data);
  const set = <K extends keyof CustomItem>(k: K, v: CustomItem[K]) => setF((p) => ({ ...p, [k]: v }));

  const urlError = f.url && !isSafeUrl(f.url) ? "http:// 또는 https://로 시작해야 합니다." : "";
  const checkError = f.check && !parseHostPort(f.check) ? "주소:포트 형식으로 입력하세요. 예) 192.168.0.20:22" : "";
  const valid = f.name.trim() && !urlError && !checkError;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSave({
      ...f,
      name: f.name.trim(),
      group: f.group?.trim() || undefined,
      url: f.url?.trim() || undefined,
      check: f.check?.trim() || undefined,
      note: f.note?.trim() || undefined,
    });
  };

  return (
    <div className="modal-back" onClick={onCancel}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h3>{item.name ? "항목 수정" : "항목 추가"}</h3>

        <label>
          <span>
            이름 <em>*</em>
          </span>
          <input autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="예) GitLab" />
        </label>

        <label>
          그룹
          <input list="groups" value={f.group ?? ""} onChange={(e) => set("group", e.target.value)} placeholder="예) 서버, 서비스, 개발" />
          <datalist id="groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>

        <label>
          여는 주소 (선택)
          <input value={f.url ?? ""} onChange={(e) => set("url", e.target.value)} placeholder="https://192.168.0.10:8006" />
          {urlError && <span className="field-err">{urlError}</span>}
        </label>

        <label>
          상태 점검 주소:포트 (선택)
          <input value={f.check ?? ""} onChange={(e) => set("check", e.target.value)} placeholder="비우면 여는 주소로 점검 · 예) 192.168.0.20:22" />
          {checkError && <span className="field-err">{checkError}</span>}
        </label>

        <label>
          연결할 가상환경 (선택)
          <select value={f.guest ?? ""} onChange={(e) => set("guest", e.target.value ? Number(e.target.value) : undefined)}>
            <option value="">없음</option>
            {guests.map((g) => (
              <option key={g.vmid} value={g.vmid}>
                {g.vmid} {g.name}
              </option>
            ))}
            {f.guest != null && !guests.some((g) => g.vmid === f.guest) && <option value={f.guest}>{f.guest}</option>}
          </select>
        </label>

        <label>
          메모 (선택)
          <textarea rows={3} value={f.note ?? ""} onChange={(e) => set("note", e.target.value)} placeholder="접속 명령, 계정 위치 등. 비밀번호는 적지 마세요." />
        </label>

        <div className="field-row">
          <span>색상</span>
          <div className="swatches">
            {COLORS.map((c) => (
              <button
                type="button"
                key={c}
                className={`swatch ${f.color === c ? "on" : ""}`}
                style={{ background: c }}
                onClick={() => set("color", c)}
                aria-label={c}
              />
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={!!f.pinned} onChange={(e) => set("pinned", e.target.checked)} /> 개요에 표시
          </label>
        </div>

        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            취소
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            저장
          </button>
        </div>
      </form>
    </div>
  );
}
