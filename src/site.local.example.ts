import type { Site } from "./site";

/**
 * 이 파일을 `site.local.ts`로 복사해 서버에 맞게 고치세요 (git에 올라가지 않습니다).
 * access의 키는 VMID입니다. ssh는 ~/.ssh/config 별칭이나 user@host.
 */
const site: Partial<Site> = {
  access: {
    "101": { ssh: "dev" },
    "102": { rdp: "192.168.0.10", rdpPort: 3389 },
    "110": { ssh: "pve", cmd: "pct enter 110" },
  },
  examples: [
    { name: "Proxmox 웹 관리", group: "서버", url: "https://192.168.0.10:8006", pinned: true, color: "#ff9650" },
    { name: "파일 서버(Samba)", group: "서버", check: "192.168.0.10:445", guest: 110, color: "#9ec5ff" },
  ],
};

export default site;
