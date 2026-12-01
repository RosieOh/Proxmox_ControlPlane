# Proxmox Dashboard

[![CI](https://github.com/RosieOh/Proxmox_ControlPlane/actions/workflows/ci.yml/badge.svg)](https://github.com/RosieOh/Proxmox_ControlPlane/actions/workflows/ci.yml)

Proxmox VE 서버를 한눈에 보고, 필요한 가상환경 이미지를 더 넣을 수 있는 Mac 데스크톱 앱입니다. Tauri 2 + React로 만들었습니다.

Friday의 검은 미니멀·유리 분위기를 따르되, 포인트 색은 **Proxmox 주황**, 상징은 **점으로 된 고리**입니다. 시작 화면(점이 모여 고리가 되고 연결 점검) → 바탕화면(가운데 상태 고리와 상태 문장, 오른쪽 위 서버 위젯) → 아래 **독**에서 앱을 **창**으로 엽니다(끌기·크기 조절·최소화·최대화, 위치 기억). 위쪽 **메뉴바**에 현재 창, 상태 한 줄, 새로고침, 연결 상태, 날짜·시계가 있습니다. 고리 색은 상태를 뜻합니다: 주황 정상 · 노랑 확인 필요 · 빨강 연결 안 됨. 문제는 아니지만 알아 둘 것(예: 메모리를 할당 기준으로만 보는 VM)은 메뉴바에 **참고 N**으로 따로 보여 주고 고리 색은 바꾸지 않습니다. 창이 오른쪽 위 서버 위젯을 가리면 위젯은 숨고, macOS **동작 줄이기**를 켜면 고리·위성이 멈춥니다.

**늘 켜 두는 기능**

- **메뉴 막대 상주 + 알림**: Mac 상단 메뉴 막대의 작은 고리 아이콘 색이 상태를 보여 줍니다. 창을 닫아도(⌘W) 앱은 남아 30초마다 서버를 점검하고, **바뀔 때만** macOS 알림을 보냅니다 — 서버 연결 끊김·복구, 가상환경 꺼짐·켜짐, 백업 실패, **백업 공백**(마지막 성공 백업 후 48시간), 저장소 80% 초과, **디스크 SMART 이상**(10분마다 확인). 보낸 알림은 **알림** 앱에 최근 200건이 남습니다(알림을 꺼도 기록). 메뉴에서 알림 끄기·종료. Dock 아이콘을 누르면 창이 다시 열립니다.
- **연결이 끊겨도 마지막 상태**: VPN이 끊기거나 망이 바뀌어도 화면이 비지 않습니다. 마지막으로 받은 값(최대 7일)을 흐리게 보여 주고 메뉴바에 “연결 끊김 · 마지막 HH:MM”을 표시하며, 다시 연결되면 자동으로 바뀝니다.
- **위성**: 바탕화면 고리 둘레를 가상환경마다 점 무리가 돕니다(켜짐 주황·꺼짐 빨강, CPU를 많이 쓸수록 빠름). 마우스를 올리면 이름·상태, 누르면 상세.
- **⌘K 빠른 실행**: 앱·가상환경(열기·터미널·웹 콘솔·원격 데스크톱)·내 항목·새로고침 검색. 단축키 ⌘1~7 앱 열기, ⌘R 새로고침.
- **콘솔 접속**(가상환경 상세 → 콘솔 접속): **터미널** = Mac 터미널에서 SSH(`~/.ssh/config`의 dev·pve 별칭·키 그대로), **웹 콘솔** = Proxmox noVNC/xterm.js를 브라우저로(웹 UI 로그인 사용), **원격 데스크톱** = Windows App. 가상환경별 접속 방법은 “접속 설정”에서 바꾸며 이 Mac의 `access.json`에만 저장됩니다. 처음 값과 “예시 추가” 항목은 `src/site.ts`의 일반 예시이고, 서버에 맞춘 값은 git에 올리지 않는 `src/site.local.ts`에 둡니다(`site.local.example.ts`를 복사해 고치기).

| 앱 | 내용 |
|---|---|
| **시스템 현황** | 핵심 지표 6개(CPU·메모리·SSD·HDD·가상환경 수·가동 시간), 최근 1시간 CPU/메모리·네트워크 그래프, 자원 할당(vCPU·메모리·디스크를 VM에 나눠 준 합계와 초과 경고), 가상환경 카드, 개요에 고정한 내 항목 |
| **가상환경** | 할당 요약(실행 수·vCPU·메모리·디스크, 서버 대비), VM·LXC 카드/표 보기, 실행 중·꺼짐 필터, 선택하면 설정·메모리 풍선 상태·연결된 내 항목·그래프·스냅샷. 메모리 풍선이 꺼진 VM은 사용률 대신 “할당 N GB”와 켜는 방법 |
| **스토리지** | 저장소별 사용률(thin 풀 경고)·용도·**가득 찰 시점 예측**(최근 30일 추세), 물리 디스크 SMART·Wearout, 가상환경별 디스크 크기 |
| **이미지** | 저장소의 ISO·컨테이너 템플릿·디스크 이미지 목록. **이미지 추가**: Mac 파일 올리기(진행률), URL로 서버가 직접 받기(체크섬 확인), Proxmox 공식 컨테이너 템플릿 받기 |
| **백업** | 마지막 성공 백업·다음 실행 요약(48시간 넘으면 경고), 백업 일정, 최근 백업 작업 성공/실패, 게스트별 백업 파일과 경과 시간(백업 없는 게스트 경고) |
| **알림** | 메뉴 막대 감시가 보낸 알림 기록(날짜별), 안 읽은 수를 독 배지로, 기록 지우기 |
| **내 항목** | 직접 추가하는 바로가기·포트 점검·메모. 그룹, 색상, 연결할 가상환경, 개요 고정. 30초마다 TCP로 살아 있는지 점검. **이 Mac에만 저장**(`custom.json`)되고 서버 연결 없이도 동작 |

서버를 바꾸는 기능은 **이미지 추가뿐**입니다. VM 켜기·끄기·삭제는 없습니다. 토큰 권한은 `PVEAuditor`(읽기) + `DashboardImages`(이미지 올리기·받기, hdd·local 저장소 한정)입니다.

## 이 Mac에 저장하는 것

앱 설정 폴더 `~/Library/Application Support/kr.local.proxmoxdashboard/`:

| 파일 | 내용 |
|---|---|
| `config.json` · `pve-root-ca.pem` | 서버 주소·노드·토큰 ID, 서버 CA (`setup-token.sh`가 만듦) |
| `custom.json` · `access.json` | 내 항목, 가상환경별 접속 방법 |
| `events.json` | 알림 기록 (최근 200건) |

화면 쪽 localStorage에는 창 위치, 알림 읽은 시각, **마지막 조회 결과**(연결 끊김 때 보여 줄 상태 값, 7일 지나면 버림)가 있습니다. 토큰 비밀값은 키체인에만 있습니다.

## 처음 설정

Mac에서 `ssh pve`가 되는 상태에서 한 번 실행합니다.

```bash
scripts/setup-token.sh
```

스크립트가 하는 일:

1. Proxmox에 사용자 `dashboard@pve`와 토큰 `app`을 만들고 `PVEAuditor`(읽기)와 `DashboardImages`(이미지 추가, hdd·local 한정) 권한을 줍니다.
2. 토큰 비밀값을 **화면에 출력하지 않고** macOS 키체인(서비스 `kr.local.proxmoxdashboard`)에 넣습니다.
3. 서버 CA 인증서 `pve-root-ca.pem`과 `config.json`을 `~/Library/Application Support/kr.local.proxmoxdashboard/`에 둡니다.

앱을 처음 실행하면 macOS가 키체인 접근을 묻습니다. **항상 허용**을 누르세요.

## 실행

```bash
npm install
npm run tauri dev      # 개발 모드
npm run tauri build    # .app / .dmg 만들기 → src-tauri/target/release/bundle/
```

PR을 올리면 GitHub Actions(macOS)가 타입 검사 · 화면 테스트(vitest) · 화면 빌드 · `cargo fmt --check` · `clippy -D warnings` · `cargo test`를 돌립니다. 올리기 전에 같은 검사를 로컬에서 돌리려면:

```bash
npx tsc --noEmit && npm test && npx vite build
(cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
```

## 보안 설계

| 항목 | 방식 |
|---|---|
| 토큰 보관 | macOS 키체인. 파일·코드·화면(JS)에 두지 않음 |
| API 호출 | Rust 백엔드만 호출. 화면은 경로만 넘기고 토큰을 모름 |
| 요청 종류 | 조회는 GET만(경로 문자 검사). 쓰기는 이미지 추가 3가지뿐이며 저장소 이름·종류·파일 이름·확장자·URL·체크섬을 Rust에서 검사 |
| 인증서 | 서버 CA(`pve-root-ca.pem`)**만** 신뢰. 시스템 CA 사용 안 함, 검증 끄기 없음 |
| 권한 | `PVEAuditor`(읽기 전용), 토큰 권한 분리(privsep) |
| 링크 열기 | http·https·mailto·tel만 허용 (opener 권한 범위) |
| 콘솔 | 앱 안에 콘솔을 넣지 않음(그러려면 토큰에 VM 전체 조작 권한 VM.Console이 필요). SSH 대상·명령은 허용 문자만 통과시켜 셸 해석·옵션 주입 불가 |
| 포트 점검 | TCP 연결만 시도하고 데이터는 보내지 않음, 2초 제한 |

## 문제 해결

| 증상 | 원인 · 조치 |
|---|---|
| "서버에 연결할 수 없습니다" | 서버 전원·랜선, Mac에서 서버 주소로 갈 수 있는 망(같은 사내망·VPN)인지 확인 |
| "서버 인증서 검증에 실패" | 서버 IP·이름이 바뀌어 인증서와 안 맞음. 서버에서 `pvecm updatecerts --force` 후 `setup-token.sh` 다시 실행 |
| "API 토큰이 거부" | 토큰이 삭제됨. `setup-token.sh` 다시 실행 |
| "권한이 없습니다" | 해당 정보에 `PVEAuditor`로 부족한 권한이 필요. 화면의 경로를 알려 주면 권한 검토 |
| VM 메모리가 “할당 16 GB”로만 보임 | 그 VM의 메모리 풍선이 꺼졌거나 드라이버가 없음. 가상환경 상세의 안내대로 켜고 VM을 완전히 껐다 켜기 |
| 화면이 흐리고 “연결 끊김 · 마지막 HH:MM” | 저장해 둔 값을 보여 주는 중. 위 “서버에 연결할 수 없습니다”와 같은 조치 |
| 저장소 예측이 안 보임 | 저장소 기록이 7일치 미만. 쌓이면 자동으로 표시 |

## 디스크 이미지(.qcow2 · .vmdk · .ova)를 넣으려면

저장소에 ‘가져오기(import)’ 용도가 켜져 있어야 합니다 (관리자 작업):

```bash
ssh pve 'pvesm set hdd --content <지금 용도>,import'
```

## 토큰 지우기

```bash
ssh pve 'pveum user token remove dashboard@pve app'
security delete-generic-password -s kr.local.proxmoxdashboard -a 'dashboard@pve!app'
```
