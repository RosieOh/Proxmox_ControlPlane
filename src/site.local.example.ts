import type { Site } from "./site";

/**
 * 이 파일을 `site.local.ts`로 복사해 서버에 맞게 고치세요 (git에 올라가지 않습니다).
 */
const site: Partial<Site> = {
  examples: [
    { name: "Proxmox 웹 관리", group: "서버", url: "https://192.168.0.10:8006", pinned: true, color: "#ff9650" },
    { name: "파일 서버(Samba)", group: "서버", check: "192.168.0.10:445", guest: 110, color: "#9ec5ff" },
  ],
};

export default site;
