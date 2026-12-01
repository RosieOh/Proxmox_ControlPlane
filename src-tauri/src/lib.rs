//! Proxmox VE 대시보드 백엔드.
//!
//! - 서버 접속 정보: 앱 설정 폴더의 `config.json`
//! - 서버 인증서: 같은 폴더의 `pve-root-ca.pem` (이 CA만 신뢰, 시스템 CA는 쓰지 않음)
//! - API 토큰 비밀값: macOS 키체인 (service = 앱 identifier, account = token_id)
//!
//! 화면(JS) 쪽은 토큰을 전혀 모릅니다. 조회는 `pve_get`(GET만),
//! 서버를 바꾸는 일은 **이미지 추가 세 가지뿐**(`image_upload`, `image_download_url`,
//! `template_download`)이며 각각 입력값을 여기서 검사합니다.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{Manager, State};

mod connect;
mod watch;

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

    let secret = cfg.as_ref().and_then(
        |c| match keyring::Entry::new(KEYCHAIN_SERVICE, &c.token_id).and_then(|e| e.get_password()) {
            Ok(s) => Some(s),
            Err(e) => {
                problems.push(format!("키체인에서 API 토큰을 찾지 못했습니다 ({e})."));
                None
            }
        },
    );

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
        && path.chars().all(|c| c.is_ascii_alphanumeric() || "/_-.=&?:%{}".contains(c))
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

// ── 이미지 추가 (ISO · 컨테이너 템플릿 · 디스크 이미지) ────────────────
// 토큰에 Datastore.AllocateTemplate(+ URL 받기는 Sys.AccessNetwork)만 있으면 됩니다.

/// 용도별로 허용하는 파일 확장자. Proxmox가 받는 형식과 같습니다.
fn allowed_ext(content: &str) -> Option<&'static [&'static str]> {
    match content {
        "iso" => Some(&[".iso", ".img"]),
        "vztmpl" => Some(&[".tar.gz", ".tar.xz", ".tar.zst"]),
        "import" => Some(&[".ova", ".qcow2", ".vmdk", ".raw"]),
        _ => None,
    }
}

fn check_image_args(storage: &str, content: &str, filename: &str) -> Result<(), String> {
    if storage.is_empty() || storage.len() > 64 || !storage.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("저장소 이름이 올바르지 않습니다.".into());
    }
    let exts = allowed_ext(content).ok_or("이미지 종류가 올바르지 않습니다 (iso·vztmpl·import).")?;
    if filename.is_empty()
        || filename.len() > 200
        || filename.starts_with('.')
        || !filename.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
    {
        return Err("파일 이름은 영문·숫자·._-+만 쓸 수 있습니다. 파일 이름을 바꾼 뒤 다시 시도하세요.".into());
    }
    let lower = filename.to_ascii_lowercase();
    if !exts.iter().any(|e| lower.ends_with(e)) {
        return Err(format!("이 종류에 맞는 확장자가 아닙니다: {}", exts.join(" ")));
    }
    Ok(())
}

#[derive(Serialize, Clone)]
struct UploadProgress {
    id: String,
    sent: u64,
    total: u64,
}

/// Mac의 파일을 서버 저장소로 올립니다. 진행률은 `upload-progress` 이벤트로 보냅니다.
/// 돌려주는 값은 서버 작업 번호(UPID)입니다.
#[tauri::command]
async fn image_upload(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    storage: String,
    content: String,
    path: String,
) -> Result<String, String> {
    use futures_util::StreamExt;
    use std::sync::atomic::{AtomicU64, Ordering};
    use tauri::Emitter;

    let filename = Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("파일 이름을 읽을 수 없습니다.")?
        .to_string();
    check_image_args(&storage, &content, &filename)?;
    let pve = current(&state)?;

    let file = tokio::fs::File::open(&path)
        .await
        .map_err(|e| format!("파일을 열 수 없습니다: {e}"))?;
    let total = file.metadata().await.map_err(|e| e.to_string())?.len();
    if total == 0 {
        return Err("빈 파일입니다.".into());
    }

    let sent = Arc::new(AtomicU64::new(0));
    let last = Arc::new(AtomicU64::new(0));
    let step = (total / 200).max(1 << 20); // 약 0.5%마다 한 번
    let (app2, id2) = (app.clone(), id.clone());
    let stream = tokio_util::io::ReaderStream::with_capacity(file, 1 << 20).map(move |chunk| {
        if let Ok(b) = &chunk {
            let now = sent.fetch_add(b.len() as u64, Ordering::Relaxed) + b.len() as u64;
            if now - last.load(Ordering::Relaxed) >= step || now == total {
                last.store(now, Ordering::Relaxed);
                let _ = app2.emit(
                    "upload-progress",
                    UploadProgress {
                        id: id2.clone(),
                        sent: now,
                        total,
                    },
                );
            }
        }
        chunk
    });

    let part = reqwest::multipart::Part::stream_with_length(reqwest::Body::wrap_stream(stream), total)
        .file_name(filename)
        .mime_str("application/octet-stream")
        .map_err(|e| e.to_string())?;
    let form = reqwest::multipart::Form::new().text("content", content).part("filename", part);

    let url = format!("{}/api2/json/nodes/{}/storage/{}/upload", pve.base_url, pve.node, storage);
    let res = pve
        .http_long
        .post(&url)
        .header("Authorization", &pve.auth)
        .multipart(form)
        .send()
        .await
        .map_err(|e| describe(&e))?;
    let v = read_data(res, "이미지 올리기 (Datastore.AllocateTemplate)").await?;
    Ok(v.as_str().unwrap_or_default().to_string())
}

/// 서버가 인터넷 주소에서 직접 받습니다. 돌려주는 값은 작업 번호(UPID)입니다.
#[tauri::command]
async fn image_download_url(
    state: State<'_, AppState>,
    storage: String,
    content: String,
    url: String,
    filename: String,
    checksum: Option<String>,
) -> Result<String, String> {
    check_image_args(&storage, &content, &filename)?;
    let parsed = reqwest::Url::parse(url.trim()).map_err(|_| "주소 형식이 올바르지 않습니다.".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("http:// 또는 https:// 주소만 받을 수 있습니다.".into());
    }
    let mut form: Vec<(&str, String)> = vec![
        ("content", content),
        ("filename", filename),
        ("url", parsed.to_string()),
        ("verify-certificates", "1".into()),
    ];
    if let Some(sum) = checksum.map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()) {
        let algo = match sum.len() {
            32 => "md5",
            40 => "sha1",
            64 => "sha256",
            128 => "sha512",
            _ => return Err("체크섬 길이가 올바르지 않습니다 (md5·sha1·sha256·sha512).".into()),
        };
        if !sum.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("체크섬은 16진수 문자만 쓸 수 있습니다.".into());
        }
        form.push(("checksum", sum));
        form.push(("checksum-algorithm", algo.into()));
    }
    let pve = current(&state)?;
    let api = format!("{}/api2/json/nodes/{}/storage/{}/download-url", pve.base_url, pve.node, storage);
    let res = pve
        .http
        .post(&api)
        .header("Authorization", &pve.auth)
        .form(&form)
        .send()
        .await
        .map_err(|e| describe(&e))?;
    let v = read_data(res, "URL로 받기 (Datastore.AllocateTemplate · Sys.AccessNetwork)").await?;
    Ok(v.as_str().unwrap_or_default().to_string())
}

/// Proxmox 공식 컨테이너 템플릿을 받습니다 (`pveam download`과 같음).
#[tauri::command]
async fn template_download(state: State<'_, AppState>, storage: String, template: String) -> Result<String, String> {
    check_image_args(&storage, "vztmpl", &template)?;
    let pve = current(&state)?;
    let api = format!("{}/api2/json/nodes/{}/aplinfo", pve.base_url, pve.node);
    let res = pve
        .http
        .post(&api)
        .header("Authorization", &pve.auth)
        .form(&[("storage", storage.as_str()), ("template", template.as_str())])
        .send()
        .await
        .map_err(|e| describe(&e))?;
    let v = read_data(res, "템플릿 받기 (Datastore.AllocateTemplate)").await?;
    Ok(v.as_str().unwrap_or_default().to_string())
}

// ── 내 항목(사용자 정의) ─────────────────────────────────────────────
// 서버와 무관하게 앱 설정 폴더의 custom.json에 저장합니다.

const CUSTOM_FILE: &str = "custom.json";
const CUSTOM_MAX_BYTES: usize = 256 * 1024;

#[tauri::command]
fn load_custom(app: tauri::AppHandle) -> Result<Value, String> {
    let path = config_dir(&app)?.join(CUSTOM_FILE);
    match fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| format!("custom.json 형식 오류: {e}")),
        Err(_) => Ok(Value::Array(vec![])),
    }
}

#[tauri::command]
fn save_custom(app: tauri::AppHandle, items: Value) -> Result<(), String> {
    if !items.is_array() {
        return Err("항목 목록 형식이 아닙니다.".into());
    }
    let text = serde_json::to_string_pretty(&items).map_err(|e| e.to_string())?;
    if text.len() > CUSTOM_MAX_BYTES {
        return Err("항목이 너무 많습니다 (256KB 초과).".into());
    }
    let dir = config_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // 쓰다가 끊겨도 기존 파일이 깨지지 않도록 임시 파일에 쓰고 바꿔치기합니다.
    let tmp = dir.join(format!("{CUSTOM_FILE}.tmp"));
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join(CUSTOM_FILE)).map_err(|e| e.to_string())
}

/// host:port에 TCP 연결이 되는지만 봅니다(데이터는 보내지 않음). 성공하면 걸린 ms.
#[tauri::command]
async fn check_tcp(host: String, port: u16) -> Result<u64, String> {
    let host = host.trim().to_string();
    if host.is_empty() || host.len() > 253 || host.contains(char::is_whitespace) {
        return Err("주소가 올바르지 않습니다.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::net::{TcpStream, ToSocketAddrs};
        let addr = (host.as_str(), port)
            .to_socket_addrs()
            .map_err(|_| "주소를 찾을 수 없습니다.".to_string())?
            .next()
            .ok_or("주소를 찾을 수 없습니다.")?;
        let start = std::time::Instant::now();
        TcpStream::connect_timeout(&addr, Duration::from_secs(2))
            .map(|_| start.elapsed().as_millis() as u64)
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::ConnectionRefused => "연결 거부 (포트 닫힘)".to_string(),
                std::io::ErrorKind::TimedOut | std::io::ErrorKind::WouldBlock => "응답 없음".to_string(),
                _ => format!("연결 실패: {e}"),
            })
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── 가상환경별 접속 방법 (SSH 대상·원격 데스크톱 주소) ─────────────────
// 내 항목처럼 이 Mac의 앱 설정 폴더(access.json)에만 저장합니다.

const ACCESS_FILE: &str = "access.json";

#[tauri::command]
fn load_access(app: tauri::AppHandle) -> Result<Value, String> {
    let path = config_dir(&app)?.join(ACCESS_FILE);
    match fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| format!("access.json 형식 오류: {e}")),
        Err(_) => Ok(Value::Null),
    }
}

#[tauri::command]
fn save_access(app: tauri::AppHandle, access: Value) -> Result<(), String> {
    if !access.is_object() {
        return Err("접속 설정 형식이 아닙니다.".into());
    }
    let text = serde_json::to_string_pretty(&access).map_err(|e| e.to_string())?;
    if text.len() > 64 * 1024 {
        return Err("접속 설정이 너무 큽니다.".into());
    }
    let dir = config_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!("{ACCESS_FILE}.tmp"));
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join(ACCESS_FILE)).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState::default())
        .manage(watch::WatchState::default())
        .setup(|app| {
            // 앱 시작 때 설정을 읽어 두어야 창을 열기 전에도 감시가 돕니다.
            if let Ok(dir) = config_dir(app.handle()) {
                let (pve, _, _) = build_client(&dir);
                if let Ok(mut slot) = app.state::<AppState>().pve.lock() {
                    *slot = pve.map(Arc::new);
                }
            }
            watch::setup_tray(app)?;
            watch::start(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // 창을 닫아도 앱은 메뉴 막대에 남아 계속 감시합니다.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            setup_status,
            pve_get,
            load_custom,
            save_custom,
            check_tcp,
            image_upload,
            image_download_url,
            template_download,
            connect::open_ssh,
            connect::open_rdp,
            load_access,
            save_access,
            watch::watch_status,
            watch::load_events,
            watch::clear_events
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Dock 아이콘을 누르면 숨긴 창을 다시 보여 줍니다.
            if let tauri::RunEvent::Reopen { .. } = event {
                watch::show_main(app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{check_image_args, valid_path};

    #[test]
    fn image_args() {
        assert!(check_image_args("hdd", "iso", "ubuntu-24.04.1-live-server-amd64.iso").is_ok());
        assert!(check_image_args("local", "vztmpl", "debian-13-standard_13.1-1_amd64.tar.zst").is_ok());
        assert!(check_image_args("hdd", "import", "app-server.vmdk").is_ok());
        assert!(check_image_args("hdd", "iso", "windows.vmdk").is_err());
        assert!(check_image_args("hdd", "iso", "../etc/passwd.iso").is_err());
        assert!(check_image_args("hdd", "iso", "한글 이름.iso").is_err());
        assert!(check_image_args("hdd/x", "iso", "a.iso").is_err());
        assert!(check_image_args("hdd", "images", "a.iso").is_err());
    }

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
