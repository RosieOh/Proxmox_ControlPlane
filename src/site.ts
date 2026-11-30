import type { Access } from "./access";
import type { CustomItem } from "./custom";

/**
 * 서버마다 다른 처음 값 (가상환경별 접속 방법, "예시 추가" 항목).
 * 저장소에는 일반 예시만 둡니다. 실제 서버 값은 git에 올리지 않는 `src/site.local.ts`에 두면
 * 빌드할 때 이 값을 덮어씁니다. 형식은 `site.local.example.ts`를 보세요.
 */
export type Site = {
  access: Record<string, Access>;
  examples: Omit<CustomItem, "id">[];
};

const GENERIC: Site = {
  access: {},
  examples: [
    { name: "Proxmox 웹 관리", group: "서버", url: "https://192.168.0.10:8006", pinned: true, color: "#ff9650" },
    { name: "개발 VM SSH", group: "서버", check: "192.168.0.20:22", note: "ssh dev", pinned: true, color: "#f2d15c" },
  ],
};

const local = Object.values(import.meta.glob<{ default: Partial<Site> }>("./site.local.ts", { eager: true }))[0]?.default;

export const SITE: Site = { ...GENERIC, ...local };
