//! Proxmox VE 대시보드 백엔드.
//!
//! - 서버 접속 정보: 앱 설정 폴더의 `config.json`
//! - 서버 인증서: 같은 폴더의 `pve-root-ca.pem` (이 CA만 신뢰, 시스템 CA는 쓰지 않음)
//! - API 토큰 비밀값: macOS 키체인 (service = 앱 identifier, account = token_id)
//!
//! 화면(JS) 쪽은 토큰을 전혀 모릅니다. 조회는 `pve_get`(GET만)으로만 합니다.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Manager, State};

const KEYCHAIN_SERVICE: &str = "kr.local.proxmoxdashboard";

#[derive(Deserialize)]
struct Config {
    base_url: String,
    node: String,
    token_id: String,
}

struct Pve {
    base_url: String,
    node: String,
    auth: String,
    http: reqwest::Client,
    /// 큰 파일 업로드용 (전체 시간 제한 없음, 연결 제한만)
    http_long: reqwest::Client,
}

#[derive(Default)]
struct AppState {
    pve: Mutex<Option<Arc<Pve>>>,
}

#[derive(Serialize)]
struct SetupStatus {
    ready: bool,
    base_url: Option<String>,
    node: Option<String>,
    token_id: Option<String>,
    config_dir: String,
    problems: Vec<String>,
}

fn build_client(dir: &Path) -> (Option<Pve>, Option<Config>, Vec<String>) {
    let mut problems = Vec::new();

    let cfg: Option<Config> = match fs::read_to_string(dir.join("config.json")) {
        Ok(s) => match serde_json::from_str(&s) {
            Ok(c) => Some(c),
            Err(e) => {
                problems.push(format!("config.json 형식 오류: {e}"));
                None
            }
        },
        Err(_) => {
            problems.push("config.json이 없습니다.".into());
            None
        }
    };

    let ca = match fs::read(dir.join("pve-root-ca.pem")) {
        Ok(b) => Some(b),
        Err(_) => {
            problems.push("서버 인증서 pve-root-ca.pem이 없습니다.".into());
            None
        }
    };

    let secret = cfg.as_ref().and_then(|c| {
        match keyring::Entry::new(KEYCHAIN_SERVICE, &c.token_id).and_then(|e| e.get_password()) {
            Ok(s) => Some(s),
            Err(e) => {
                problems.push(format!("키체인에서 API 토큰을 찾지 못했습니다 ({e})."));
                None
            }
        }
    });

    let (Some(c), Some(ca), Some(secret)) = (cfg.as_ref(), ca, secret) else {
        return (None, cfg, problems);
    };

    let cert = match reqwest::Certificate::from_pem(&ca) {
        Ok(c) => c,
        Err(e) => {
            problems.push(format!("서버 인증서를 읽지 못했습니다: {e}"));
            return (None, cfg, problems);
        }
    };

    let base = || {
        reqwest::Client::builder()
            .tls_built_in_root_certs(false)
            .add_root_certificate(cert.clone())
            .connect_timeout(Duration::from_secs(4))
    };
    let (http, http_long) = match (base().timeout(Duration::from_secs(10)).build(), base().build()) {
        (Ok(h), Ok(l)) => (h, l),
        (Err(e), _) | (_, Err(e)) => {
            problems.push(format!("HTTP 클라이언트 생성 실패: {e}"));
            return (None, cfg, problems);
        }
    };

    let pve = Pve {
        base_url: c.base_url.trim_end_matches('/').to_string(),
        node: c.node.clone(),
        auth: format!("PVEAPIToken={}={}", c.token_id, secret),
        http,
        http_long,
    };
    (Some(pve), cfg, problems)
}

fn config_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// 설정을 (다시) 읽고 클라이언트를 만듭니다. 화면의 "다시 확인" 버튼도 이것을 부릅니다.
#[tauri::command]
fn setup_status(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<SetupStatus, String> {
    let dir = config_dir(&app)?;
    let (pve, cfg, problems) = build_client(&dir);
    let ready = pve.is_some();
    *state.pve.lock().map_err(|e| e.to_string())? = pve.map(Arc::new);
    Ok(SetupStatus {
        ready,
        base_url: cfg.as_ref().map(|c| c.base_url.clone()),
        node: cfg.as_ref().map(|c| c.node.clone()),
        token_id: cfg.as_ref().map(|c| c.token_id.clone()),
        config_dir: dir.display().to_string(),
        problems,
    })
}

/// 경로는 `/nodes/{node}/status`처럼 `/api2/json` 뒤쪽만 받습니다. GET만 합니다.
fn valid_path(path: &str) -> bool {
    path.starts_with('/')
        && !path.contains("..")
        && !path.contains("//")
        && path
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "/_-.=&?:%{}".contains(c))
}

fn describe(e: &reqwest::Error) -> String {
    let dbg = format!("{e:?}");
    if dbg.contains("UnknownIssuer") || dbg.contains("NotValidForName") || dbg.contains("certificate") {
        format!("서버 인증서 검증에 실패했습니다. 서버 주소나 인증서가 바뀌었는지 확인하세요. ({e})")
    } else if e.is_timeout() || e.is_connect() {
        "서버에 연결할 수 없습니다. 서버 전원, 랜선, 망(인터넷망·VPN)을 확인하세요.".into()
    } else {
        e.to_string()
    }
}

fn current(state: &State<'_, AppState>) -> Result<Arc<Pve>, String> {
    state
        .pve
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .ok_or_else(|| "연결 안 됨 · 서버 연결 설정이 끝나지 않았습니다 (위쪽 안내 참고).".to_string())
}

/// 응답 상태를 사람이 읽을 메시지로 바꾸고 `data`만 돌려줍니다.
async fn read_data(res: reqwest::Response, what: &str) -> Result<Value, String> {
    let status = res.status();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err("API 토큰이 거부되었습니다. 토큰이 삭제·만료되었는지 확인하세요.".into());
    }
    if status == reqwest::StatusCode::FORBIDDEN {
        return Err(format!("권한이 없습니다: {what}"));
    }
    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        let body: String = body.chars().take(300).collect();
        return Err(format!("서버 오류 {status}: {body}"));
    }
    let mut v: Value = res.json().await.map_err(|e| describe(&e))?;
    Ok(v["data"].take())
}

/// GET 한 번. 화면의 `pve_get`과 백그라운드 감시(watch)가 같이 씁니다.
async fn api_get(pve: &Pve, path: &str) -> Result<Value, String> {
    let url = format!("{}/api2/json{}", pve.base_url, path.replace("{node}", &pve.node));
    let res = pve
        .http
        .get(&url)
        .header("Authorization", &pve.auth)
        .send()
        .await
        .map_err(|e| describe(&e))?;
    read_data(res, path).await
}

#[tauri::command]
async fn pve_get(path: String, state: State<'_, AppState>) -> Result<Value, String> {
    if !valid_path(&path) {
        return Err(format!("허용되지 않는 경로: {path}"));
    }
    let pve = current(&state)?;
    api_get(&pve, &path).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            setup_status,
            pve_get
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::valid_path;

    #[test]
    fn path_rules() {
        assert!(valid_path("/nodes/{node}/status"));
        assert!(valid_path("/nodes/{node}/qemu/101/rrddata?timeframe=hour&cf=AVERAGE"));
        assert!(valid_path("/nodes/{node}/storage/hdd/content?content=backup"));
        assert!(!valid_path("nodes/pve"));
        assert!(!valid_path("/../etc"));
        assert!(!valid_path("//evil.example/x"));
        assert!(!valid_path("/nodes/pve status"));
    }
}
