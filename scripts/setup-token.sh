#!/usr/bin/env bash
# Proxmox Dashboard 처음 설정 (Mac에서 실행)
#
#  1. Proxmox에 읽기 전용 사용자 dashboard@pve와 API 토큰 app을 만듭니다 (PVEAuditor).
#  2. 토큰 비밀값을 화면에 출력하지 않고 macOS 키체인에 바로 넣습니다.
#  3. 서버 CA 인증서(pve-root-ca.pem)와 config.json을 앱 설정 폴더에 둡니다.
#
# 사용법: scripts/setup-token.sh [ssh 별칭=pve] [서버 주소=https://<서버 첫 IP>:8006]
# 다시 실행하면 토큰을 새로 발급합니다(이전 토큰은 삭제).
set -euo pipefail

SSH_HOST="${1:-pve}"
BASE_URL="${2:-}"
PVE_USER="dashboard@pve"
TOKEN_NAME="app"
TOKEN_ID="${PVE_USER}!${TOKEN_NAME}"
SERVICE="kr.local.proxmoxdashboard"
DIR="$HOME/Library/Application Support/$SERVICE"

echo "▶ 서버 연결 확인 ($SSH_HOST)"
NODE=$(ssh -o ConnectTimeout=5 "$SSH_HOST" hostname)
if [ -z "$BASE_URL" ]; then
  BASE_URL="https://$(ssh "$SSH_HOST" "hostname -I | awk '{print \$1}'"):8006"
fi
echo "  서버 주소: $BASE_URL"

echo "▶ 읽기 전용 사용자 준비 ($PVE_USER)"
ssh "$SSH_HOST" "pveum user list --output-format json | grep -q '\"userid\":\"$PVE_USER\"' \
  || pveum user add $PVE_USER --comment 'Proxmox Dashboard (read-only)'
pveum acl modify / --users $PVE_USER --roles PVEAuditor"

echo "▶ API 토큰 발급 (비밀값은 출력하지 않음)"
SECRET=$(ssh "$SSH_HOST" "pveum user token remove $PVE_USER $TOKEN_NAME >/dev/null 2>&1 || true
pveum user token add $PVE_USER $TOKEN_NAME --privsep 1 --comment 'Proxmox Dashboard' --output-format json" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["value"])')
ssh "$SSH_HOST" "pveum acl modify / --tokens '$TOKEN_ID' --roles PVEAuditor"

echo "▶ 이미지 추가 권한 (ISO·템플릿·디스크 이미지 올리기/받기만, hdd·local 저장소에 한정)"
# Datastore.AllocateTemplate: 이미지 올리기·템플릿 받기 / Sys.AccessNetwork: 서버가 URL에서 받기
# VM 켜기·끄기·삭제 같은 권한은 주지 않습니다.
ssh "$SSH_HOST" "set -e
if ! pveum role list --output-format json | grep -q '\"roleid\":\"DashboardImages\"'; then
  pveum role add DashboardImages --privs 'Datastore.AllocateTemplate,Datastore.Audit,Sys.AccessNetwork' 2>/dev/null \
    || { echo '  (이 버전에는 Sys.AccessNetwork가 없어 URL로 받기는 빠집니다)'; pveum role add DashboardImages --privs 'Datastore.AllocateTemplate,Datastore.Audit'; }
fi
# 주의: 더 구체적인 경로에 준 권한은 상위(/)에서 물려받은 PVEAuditor를 대체합니다.
# 그래서 이 경로들에는 읽기(PVEAuditor)와 이미지 추가(DashboardImages)를 함께 줍니다.
for s in hdd local; do
  pvesm status --storage \$s >/dev/null 2>&1 && pveum acl modify /storage/\$s --users $PVE_USER --tokens '$TOKEN_ID' --roles PVEAuditor,DashboardImages
done
pveum acl modify /nodes/$NODE --users $PVE_USER --tokens '$TOKEN_ID' --roles PVEAuditor,DashboardImages"

echo "▶ 키체인에 저장 (서비스 $SERVICE / 계정 $TOKEN_ID)"
security add-generic-password -U -s "$SERVICE" -a "$TOKEN_ID" -l "Proxmox Dashboard API token" -w "$SECRET"
unset SECRET

echo "▶ 서버 인증서와 설정 파일"
mkdir -p "$DIR"
scp -q "$SSH_HOST:/etc/pve/pve-root-ca.pem" "$DIR/pve-root-ca.pem"
cat > "$DIR/config.json" <<EOF
{
  "base_url": "$BASE_URL",
  "node": "$NODE",
  "token_id": "$TOKEN_ID"
}
EOF

echo
echo "✅ 완료"
echo "   설정 폴더: $DIR"
echo "   앱을 처음 실행하면 키체인 접근을 묻습니다 → '항상 허용'을 누르세요."
