import { useState } from "react";
import { groupByDay, useClearEvents, useEvents } from "../alerts";
import { clock } from "../format";
import { Icon } from "../icons";
import { ErrorBox, Loading } from "../ui";

/** 메뉴 막대 감시가 보낸 알림 기록 (최근 200건, 이 Mac에만 저장). */
export function AlertsPage() {
  const events = useEvents();
  const clear = useClearEvents();
  const [confirm, setConfirm] = useState(false);

  if (events.error) return <ErrorBox error={events.error} />;
  if (!events.data) return <Loading />;

  const days = groupByDay(events.data);
  return (
    <div className="stack">
      <div className="toolbar">
        <p className="muted small">상태가 바뀔 때 보낸 알림입니다. 알림 받기를 꺼도 여기에는 남습니다.</p>
        {events.data.length > 0 && (
          <button
            className={confirm ? "danger" : ""}
            onClick={() => (confirm ? clear.mutate(undefined, { onSettled: () => setConfirm(false) }) : setConfirm(true))}
            onBlur={() => setConfirm(false)}
          >
            {confirm ? "한 번 더 누르면 지웁니다" : "기록 지우기"}
          </button>
        )}
      </div>
      {clear.error && <ErrorBox error={clear.error} />}
      {days.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">
            <Icon.bell />
          </div>
          <strong>아직 알림이 없습니다</strong>
          <p className="muted">서버 연결 끊김, 가상환경 꺼짐, 백업 공백·실패, 저장소 80%, 디스크 이상이 생기면 여기에 남습니다.</p>
        </div>
      ) : (
        days.map(({ day, items }) => (
          <section key={day} className="alert-day">
            <h4 className="group-title">
              {day} <span className="muted">{items.length}</span>
            </h4>
            <ul className="alert-list">
              {items.map((e, i) => (
                <li key={`${e.at}-${i}`} className={tone(e.title)}>
                  <span className="mono muted">{clock(e.at)}</span>
                  <div>
                    <strong>{e.title}</strong>
                    {e.body && <p>{e.body}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

/** 제목으로 색만 구분 (복구·켜짐은 초록, 그 밖은 주의). */
function tone(title: string): string {
  return /다시 연결|켜짐/.test(title) ? "good" : "bad";
}
