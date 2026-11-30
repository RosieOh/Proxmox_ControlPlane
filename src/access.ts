import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { setupStatus, type Resource } from "./api";
import { SITE } from "./site";

/**
 * 가상환경별 접속 방법. 이 Mac의 access.json에만 저장합니다.
 * ssh: ~/.ssh/config의 별칭(dev, pve)이나 user@host. cmd: 접속 후 실행할 명령(예: pct enter 110).
 */
export type Access = { ssh?: string; port?: number; cmd?: string; rdp?: string; rdpPort?: number; rdpUser?: string };
export type AccessMap = Record<string, Access>;

/** 처음 값은 site.ts(서버별 값은 site.local.ts)에서 옵니다. 화면에서 바꿀 수 있습니다. */
export const DEFAULT_ACCESS: AccessMap = SITE.access;

export function useAccess() {
  return useQuery({
    queryKey: ["access"],
    queryFn: async () => (await invoke<AccessMap | null>("load_access")) ?? DEFAULT_ACCESS,
    staleTime: Infinity,
  });
}

export function useSaveAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (access: AccessMap) => invoke<void>("save_access", { access }),
    onMutate: (access) => qc.setQueryData(["access"], access),
    onError: () => qc.invalidateQueries({ queryKey: ["access"] }),
  });
}

export function useSetup() {
  return useQuery({ queryKey: ["setup"], queryFn: setupStatus, staleTime: Infinity, retry: false });
}

export function sshCommand(a?: Access): string | undefined {
  if (!a?.ssh) return undefined;
  const parts = ["ssh"];
  if (a.port) parts.push("-p", String(a.port));
  if (a.cmd) parts.push("-t");
  parts.push(a.ssh);
  if (a.cmd) parts.push(`'${a.cmd}'`);
  return parts.join(" ");
}

export const openSsh = (g: Resource, a: Access) =>
  invoke<void>("open_ssh", { label: `${g.vmid} ${g.name ?? ""}`.trim(), target: a.ssh, port: a.port ?? null, command: a.cmd ?? null });

export const openRdp = (a: Access) => invoke<void>("open_rdp", { host: a.rdp, port: a.rdpPort ?? null, user: a.rdpUser ?? null });

/**
 * Proxmox 웹 UI에서 그 가상환경의 콘솔 탭을 바로 엽니다.
 * 콘솔 단독 주소(?console=…)는 브라우저가 로그인돼 있지 않으면 "401 No ticket"으로 끝나지만,
 * 웹 UI 주소는 로그인 창을 먼저 띄우고 로그인 뒤 그 탭으로 이동합니다.
 *
 * 주소 뒤 #v1:… 는 Proxmox StateProvider 형식입니다 (pvemanagerlib.js, PVE 9.2 확인):
 * 칸 순서 view · rid · ltab · nodetab · storagetab · sdntab · pooltab · kvmtab · lxctab · dctab
 * 숫자는 사전 값(server=0, tasks=4, console=8), "=" 뒤는 문자열입니다.
 * VM 콘솔 탭 = kvmtab "console", 컨테이너 콘솔 탭 = lxctab "consolejs".
 */
export function webConsoleUrl(base: string, _node: string, g: Resource): string {
  const lxc = g.type === "lxc";
  const rid = `=${encodeURIComponent(`${lxc ? "lxc" : "qemu"}/${g.vmid}`)}`;
  const slots = ["0", rid, "4", "", "", "", "", lxc ? "" : "8", lxc ? "=consolejs" : "", ""];
  return `${base.replace(/\/$/, "")}/#v1:${slots.join(":")}`;
}

export const openWebConsole = (base: string, node: string, g: Resource) => openUrl(webConsoleUrl(base, node, g));
