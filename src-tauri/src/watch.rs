//! 백그라운드 감시: 30초마다 서버를 보고 메뉴 막대 아이콘 색을 바꾸고,
//! 상황이 **바뀔 때만** macOS 알림을 보냅니다. 창을 닫아도 계속 돕니다.
//!
//! 알림 대상: 서버 연결 끊김·복구, 가상환경 꺼짐·켜짐, 백업 실패, 백업 공백(48시간), 저장소 80% 초과,
//! 디스크 SMART 이상(10분마다 확인).

use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, Runtime,
    image::Image,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
};
use tauri_plugin_notification::NotificationExt;

use super::{AppState, api_get};

const TRAY_ID: &str = "main";
const INTERVAL: Duration = Duration::from_secs(30);
/// 마지막 성공 백업이 이만큼 지나면 경고 (화면 src/backup.ts와 같은 기준).
const BACKUP_STALE_SECS: u64 = 48 * 3600;
/// SMART는 서버가 디스크를 직접 읽으므로 20번(10분)에 한 번만 봅니다.
const DISK_EVERY: u32 = 20;

/// 화면에도 같은 내용을 보여 줄 수 있도록 마지막 결과를 들고 있습니다.
#[derive(Serialize, Clone, Default)]
pub struct WatchStatus {
    pub state: String,
    pub headline: String,
    pub checked_at: u64,
}

#[derive(Default)]
pub struct WatchState {
    notify: AtomicBool,
    last: Mutex<WatchStatus>,
    status_item: Mutex<Option<MenuItem<tauri::Wry>>>,
}

#[tauri::command]
pub fn watch_status(state: tauri::State<'_, WatchState>) -> WatchStatus {
    state.last.lock().map(|l| l.clone()).unwrap_or_default()
}

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let ws = app.state::<WatchState>();
    ws.notify.store(true, Ordering::Relaxed);

    let status = MenuItem::with_id(app, "status", "상태 확인 중…", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Proxmox Dashboard 열기", true, None::<&str>)?;
    let notify = CheckMenuItem::with_id(app, "notify", "알림 받기", true, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&status, &sep1, &open, &notify, &sep2, &quit])?;
    *ws.status_item.lock().unwrap() = Some(status);

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon("loading"))
        .tooltip("Proxmox Dashboard")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, ev| match ev.id().as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            "notify" => {
                let ws = app.state::<WatchState>();
                let on = !ws.notify.load(Ordering::Relaxed);
                ws.notify.store(on, Ordering::Relaxed);
            }
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn icon(state: &str) -> Image<'static> {
    let bytes: &'static [u8] = match state {
        "ok" => include_bytes!("../icons/tray-ok.png"),
        "warn" => include_bytes!("../icons/tray-warn.png"),
        _ => include_bytes!("../icons/tray-down.png"),
    };
    Image::from_bytes(bytes).expect("tray icon png")
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut mem = Memory::default();
        loop {
            tick(&app, &mut mem).await;
            tokio::time::sleep(INTERVAL).await;
        }
    });
}

/// 직전 상태. 바뀐 것만 알리기 위해 기억합니다.
#[derive(Default)]
struct Memory {
    primed: bool,
    online: Option<bool>,
    guests: HashMap<u64, (String, bool)>,
    hot: HashSet<String>,
    last_backup: Option<String>,
    backup_stale: bool,
    ticks: u32,
    /// SMART 문제 디스크 (devpath → health). 다음 확인 전까지 경고를 유지합니다.
    bad_disks: HashMap<String, String>,
}

struct Snapshot {
    state: &'static str,
    headline: String,
    events: Vec<(String, String)>,
}

async fn tick(app: &AppHandle, mem: &mut Memory) {
    let snap = check(app, mem).await;
    let ws = app.state::<WatchState>();

    if mem.primed && ws.notify.load(Ordering::Relaxed) {
        for (title, body) in &snap.events {
            let _ = app.notification().builder().title(title).body(body).show();
        }
    }
    mem.primed = true;

    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(icon(snap.state)));
        let _ = tray.set_tooltip(Some(format!("Proxmox · {}", snap.headline)));
    }
    if let Some(item) = ws.status_item.lock().ok().and_then(|g| g.clone()) {
        let _ = item.set_text(&snap.headline);
    }
    let status = WatchStatus {
        state: snap.state.into(),
        headline: snap.headline,
        checked_at: now_secs(),
    };
    if let Ok(mut l) = ws.last.lock() {
        *l = status.clone();
    }
    let _ = app.emit("watch-status", status);
}

async fn check(app: &AppHandle, mem: &mut Memory) -> Snapshot {
    let mut events = Vec::new();
    let pve = app.state::<AppState>().pve.lock().ok().and_then(|g| g.clone());
    let Some(pve) = pve else {
        return Snapshot {
            state: "down",
            headline: "서버 연결 설정 필요".into(),
            events,
        };
    };

    // 1) 연결
    let node = match api_get(&pve, "/nodes/{node}/status").await {
        Ok(v) => v,
        Err(e) => {
            if mem.online != Some(false) {
                events.push(("Proxmox 서버에 연결할 수 없습니다".into(), short(&e)));
            }
            mem.online = Some(false);
            return Snapshot {
                state: "down",
                headline: "서버에 연결할 수 없음".into(),
                events,
            };
        }
    };
    if mem.online == Some(false) {
        events.push(("Proxmox 서버에 다시 연결되었습니다".into(), pve.base_url.clone()));
    }
    mem.online = Some(true);

    let mut warnings: Vec<String> = Vec::new();

    // 2) 가상환경 꺼짐·켜짐
    let mut alloc_mem = 0u64;
    if let Ok(Value::Array(res)) = api_get(&pve, "/cluster/resources").await {
        let mut seen = HashMap::new();
        for r in &res {
            let t = r["type"].as_str().unwrap_or_default();
            if (t != "qemu" && t != "lxc") || r["template"].as_u64() == Some(1) {
                continue;
            }
            let Some(id) = r["vmid"].as_u64() else { continue };
            let name = r["name"].as_str().unwrap_or_default().to_string();
            let on = r["status"].as_str() == Some("running");
            alloc_mem += r["maxmem"].as_u64().unwrap_or(0);
            if let Some((_, was_on)) = mem.guests.get(&id) {
                if *was_on && !on {
                    events.push((format!("{id} {name} 꺼짐"), "가상환경이 실행 중이 아닙니다.".into()));
                } else if !*was_on && on {
                    events.push((format!("{id} {name} 켜짐"), "가상환경이 다시 실행 중입니다.".into()));
                }
            }
            if !on {
                warnings.push(format!("꺼짐 {id} {name}"));
            }
            seen.insert(id, (name, on));
        }
        mem.guests = seen;
    }

    // 3) 저장소 80%
    if let Ok(Value::Array(st)) = api_get(&pve, "/nodes/{node}/storage").await {
        for s in &st {
            let (Some(used), Some(total)) = (s["used"].as_u64(), s["total"].as_u64()) else {
                continue;
            };
            if total == 0 || s["active"].as_u64() != Some(1) {
                continue;
            }
            let name = s["storage"].as_str().unwrap_or_default().to_string();
            let f = used as f64 / total as f64;
            if f >= 0.8 {
                if mem.hot.insert(name.clone()) {
                    events.push((
                        format!("저장소 {name} {}% 사용", (f * 100.0) as u32),
                        "80%를 넘었습니다. 정리가 필요합니다.".into(),
                    ));
                }
                warnings.push(format!("{name} {}%", (f * 100.0) as u32));
            } else if f < 0.78 {
                mem.hot.remove(&name);
            }
        }
    }

    // 4) 백업 실패 (가장 최근 끝난 vzdump 작업) · 백업 공백 (마지막 성공이 48시간 전)
    if let Ok(Value::Array(tasks)) = api_get(&pve, "/nodes/{node}/tasks?typefilter=vzdump&limit=30").await {
        if let Some(t) = tasks.iter().find(|t| t["endtime"].is_number()) {
            let upid = t["upid"].as_str().unwrap_or_default().to_string();
            let ok = t["status"].as_str() == Some("OK");
            if mem.last_backup.as_deref() != Some(upid.as_str()) {
                if mem.last_backup.is_some() && !ok {
                    events.push(("백업 실패".into(), t["status"].as_str().unwrap_or("알 수 없는 오류").to_string()));
                }
                mem.last_backup = Some(upid);
            }
            if !ok {
                warnings.push("최근 백업 실패".into());
            }
        }
        let last_ok = tasks
            .iter()
            .filter(|t| t["status"].as_str() == Some("OK"))
            .filter_map(|t| t["endtime"].as_u64())
            .max();
        match stale_days(now_secs(), last_ok) {
            Some(days) => {
                warnings.push(format!("마지막 백업 {days}일 전"));
                if !mem.backup_stale {
                    events.push((
                        format!("백업이 {days}일째 없습니다"),
                        "마지막 성공 백업 후 48시간이 지났습니다. 서버 전원과 백업 일정을 확인하세요.".into(),
                    ));
                }
                mem.backup_stale = true;
            }
            None => mem.backup_stale = false,
        }
    }

    // 5) 디스크 SMART (10분마다)
    if mem.ticks.is_multiple_of(DISK_EVERY)
        && let Ok(Value::Array(disks)) = api_get(&pve, "/nodes/{node}/disks/list").await
    {
        let mut bad = HashMap::new();
        for d in &disks {
            let health = d["health"].as_str().unwrap_or_default();
            if disk_bad(health) {
                let name = [d["devpath"].as_str(), d["model"].as_str()]
                    .into_iter()
                    .flatten()
                    .collect::<Vec<_>>()
                    .join(" ");
                if !mem.bad_disks.contains_key(&name) {
                    events.push((
                        format!("디스크 이상 · {name}"),
                        format!("SMART 상태가 {health}입니다. 백업을 확인하고 디스크 교체를 준비하세요."),
                    ));
                }
                bad.insert(name, health.to_string());
            }
        }
        mem.bad_disks = bad;
    }
    mem.ticks = mem.ticks.wrapping_add(1);
    for (name, health) in &mem.bad_disks {
        warnings.push(format!("디스크 {name} {health}"));
    }

    // 6) 메모리
    let total_mem = node["memory"]["total"].as_u64().unwrap_or(0);
    if total_mem > 0 && alloc_mem > total_mem {
        warnings.push("VM 메모리 합계 초과".into());
    }

    let running = mem.guests.values().filter(|(_, on)| *on).count();
    if warnings.is_empty() {
        Snapshot {
            state: "ok",
            headline: format!("정상 · 가상환경 {running}/{} 실행", mem.guests.len()),
            events,
        }
    } else {
        Snapshot {
            state: "warn",
            headline: format!("확인 필요 · {}", warnings.join(", ")),
            events,
        }
    }
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

/// SMART 결과가 문제인지 (화면 src/disks.ts와 같은 기준). PASSED·OK는 정상, 모르는 값은 판정 안 함.
fn disk_bad(health: &str) -> bool {
    !matches!(
        health.trim().to_ascii_uppercase().as_str(),
        "PASSED" | "OK" | "" | "UNKNOWN" | "N/A"
    )
}

/// 마지막 성공 백업이 48시간을 넘었으면 지난 일수. 기록이 없으면 판단하지 않습니다.
fn stale_days(now: u64, last_ok: Option<u64>) -> Option<u64> {
    let age = now.checked_sub(last_ok?)?;
    (age > BACKUP_STALE_SECS).then_some(age / 86_400)
}

fn short(s: &str) -> String {
    s.chars().take(120).collect()
}

#[cfg(test)]
mod tests {
    use super::{disk_bad, stale_days};

    const H: u64 = 3600;
    const NOW: u64 = 1_800_000_000;

    #[test]
    fn backup_staleness() {
        assert_eq!(stale_days(NOW, Some(NOW - 47 * H)), None);
        assert_eq!(stale_days(NOW, Some(NOW - 48 * H)), None);
        assert_eq!(stale_days(NOW, Some(NOW - 49 * H)), Some(2));
        assert_eq!(stale_days(NOW, Some(NOW - (9 * 24 + 3) * H)), Some(9));
        // 기록 없음·시계가 뒤로 간 경우는 판단하지 않음
        assert_eq!(stale_days(NOW, None), None);
        assert_eq!(stale_days(NOW, Some(NOW + H)), None);
    }

    #[test]
    fn smart_health() {
        assert!(!disk_bad("PASSED"));
        assert!(!disk_bad(" ok "));
        assert!(!disk_bad("UNKNOWN"));
        assert!(!disk_bad(""));
        assert!(disk_bad("FAILED"));
        assert!(disk_bad("FAILING_NOW"));
    }
}
