//! Mac에서 가상환경 콘솔 열기.
//!
//! - 터미널(SSH): `.command` 파일을 만들어 Terminal로 엽니다. `~/.ssh/config`(dev·pve 별칭,
//!   ProxyJump)를 그대로 씁니다. 셸 해석을 거치지 않도록 모든 입력을 허용 문자로만 제한합니다.
//! - 원격 데스크톱: `.rdp` 파일을 만들어 Windows App으로 엽니다.
//!
//! 웹 콘솔(noVNC)은 화면에서 브라우저로 Proxmox 주소를 여는 것이라 여기서 다루지 않습니다.

use std::{fs, os::unix::fs::PermissionsExt, path::PathBuf, process::Command};
use tauri::Manager;

fn safe(s: &str, extra: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

fn launch_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("launch");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // 지난 실행 파일 정리 (하루 지난 것)
    if let Ok(rd) = fs::read_dir(&dir) {
        for e in rd.flatten() {
            let old = e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .map(|d| d.as_secs() > 86_400);
            if old == Some(true) {
                let _ = fs::remove_file(e.path());
            }
        }
    }
    Ok(dir)
}

/// SSH 명령 문자열 (화면에 보여 주고 복사할 때도 같은 규칙을 씁니다).
fn ssh_args(target: &str, port: Option<u16>, command: Option<&str>) -> Result<Vec<String>, String> {
    if !safe(target, "._-@", 120) || target.starts_with('-') {
        return Err("SSH 대상은 영문·숫자·._-@ 만 쓸 수 있습니다. 예) dev, user@192.168.0.20".into());
    }
    let mut args = Vec::new();
    if let Some(p) = port {
        args.push("-p".into());
        args.push(p.to_string());
    }
    let cmd = command.map(str::trim).filter(|c| !c.is_empty());
    if let Some(c) = cmd {
        if !safe(c, " ._/-", 120) {
            return Err("접속 후 실행할 명령은 영문·숫자·공백·._/- 만 쓸 수 있습니다. 예) pct enter 110".into());
        }
        args.push("-t".into());
    }
    args.push(target.into());
    if let Some(c) = cmd {
        args.push(c.into());
    }
    Ok(args)
}

#[tauri::command]
pub fn open_ssh(app: tauri::AppHandle, label: String, target: String, port: Option<u16>, command: Option<String>) -> Result<(), String> {
    let args = ssh_args(&target, port, command.as_deref())?;
    let title = if safe(&label, " ._-", 60) { label } else { "ssh".into() };
    let dir = launch_dir(&app)?;
    let file = dir.join(format!("ssh-{}.command", std::process::id() as u64 ^ now_nanos()));
    // 인자는 모두 허용 문자만 통과했으므로 작은따옴표로 감싸면 셸이 다르게 해석할 수 없습니다.
    let quoted: Vec<String> = args.iter().map(|a| format!("'{a}'")).collect();
    let script = format!(
        "#!/bin/zsh\nprintf '\\e]0;{title}\\a'\nclear\necho '▶ ssh {}'\nexec /usr/bin/ssh {}\n",
        args.join(" "),
        quoted.join(" ")
    );
    fs::write(&file, script).map_err(|e| e.to_string())?;
    fs::set_permissions(&file, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    Command::new("/usr/bin/open")
        .args(["-a", "Terminal"])
        .arg(&file)
        .status()
        .map_err(|e| format!("터미널을 열 수 없습니다: {e}"))
        .and_then(|s| {
            if s.success() {
                Ok(())
            } else {
                Err("터미널을 열 수 없습니다.".into())
            }
        })
}

#[tauri::command]
pub fn open_rdp(app: tauri::AppHandle, host: String, port: Option<u16>, user: Option<String>) -> Result<(), String> {
    if !safe(&host, ".-", 100) {
        return Err("원격 데스크톱 주소가 올바르지 않습니다.".into());
    }
    let mut rdp = format!(
        "full address:s:{}:{}\nprompt for credentials:i:1\nscreen mode id:i:1\n",
        host,
        port.unwrap_or(3389)
    );
    if let Some(u) = user.as_deref().map(str::trim).filter(|u| !u.is_empty()) {
        if !safe(u, "._-@\\", 64) {
            return Err("사용자 이름이 올바르지 않습니다.".into());
        }
        rdp.push_str(&format!("username:s:{u}\n"));
    }
    let file = launch_dir(&app)?.join(format!("{}.rdp", host.replace('.', "-")));
    fs::write(&file, rdp).map_err(|e| e.to_string())?;
    let ok = Command::new("/usr/bin/open")
        .arg(&file)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if ok {
        Ok(())
    } else {
        Err("원격 데스크톱 앱(Windows App)이 없습니다. App Store에서 'Windows App'을 설치하세요.".into())
    }
}

fn now_nanos() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::ssh_args;

    #[test]
    fn ssh_rules() {
        assert_eq!(ssh_args("dev", None, None).unwrap(), vec!["dev"]);
        assert_eq!(
            ssh_args("pve", None, Some("pct enter 110")).unwrap(),
            vec!["-t", "pve", "pct enter 110"]
        );
        assert_eq!(
            ssh_args("user@192.168.0.20", Some(22), None).unwrap(),
            vec!["-p", "22", "user@192.168.0.20"]
        );
        assert!(ssh_args("-oProxyCommand=x", None, None).is_err());
        assert!(ssh_args("dev; rm -rf /", None, None).is_err());
        assert!(ssh_args("dev", None, Some("ls; reboot")).is_err());
        assert!(ssh_args("dev", None, Some("$(id)")).is_err());
        assert!(ssh_args("a'b", None, None).is_err());
    }
}
