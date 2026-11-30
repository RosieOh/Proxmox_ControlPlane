import { invoke } from "@tauri-apps/api/core";

/** 백엔드가 토큰을 붙여 GET 요청만 합니다. `{node}`는 설정의 노드 이름으로 바뀝니다. */
export const pveGet = <T,>(path: string) => invoke<T>("pve_get", { path });

export const setupStatus = () => invoke<SetupStatus>("setup_status");

export type SetupStatus = {
  ready: boolean;
  base_url: string | null;
  node: string | null;
  token_id: string | null;
  config_dir: string;
  problems: string[];
};

export type NodeStatus = {
  cpu: number;
  memory: { used: number; total: number; free: number };
  rootfs: { used: number; total: number };
  uptime: number;
  pveversion: string;
  kversion?: string;
  cpuinfo: { cpus: number; model: string; sockets?: number };
  loadavg: string[];
};

export type Resource = {
  id: string;
  type: "qemu" | "lxc" | "node" | "storage" | "sdn" | "pool" | string;
  node?: string;
  vmid?: number;
  name?: string;
  status?: string;
  template?: number;
  cpu?: number;
  maxcpu?: number;
  mem?: number;
  maxmem?: number;
  disk?: number;
  maxdisk?: number;
  uptime?: number;
  storage?: string;
};

export type StorageInfo = {
  storage: string;
  type: string;
  content: string;
  active: number;
  enabled?: number;
  total?: number;
  used?: number;
  avail?: number;
};

export type Task = {
  upid: string;
  type: string;
  id?: string;
  user: string;
  starttime: number;
  endtime?: number;
  status?: string;
};

export type BackupFile = {
  volid: string;
  vmid?: number;
  size: number;
  ctime: number;
  format?: string;
  notes?: string;
  protected?: number;
};

export type BackupJob = {
  id: string;
  type?: string;
  schedule?: string;
  starttime?: string;
  storage?: string;
  all?: number;
  vmid?: string;
  exclude?: string;
  enabled?: number;
  mode?: string;
  compress?: string;
  "prune-backups"?: string | Record<string, string | number>;
  "next-run"?: number;
};

export type Snapshot = {
  name: string;
  snaptime?: number;
  description?: string;
  parent?: string;
  vmstate?: number;
};

/** PVE 버전에 따라 rrd 필드 이름이 조금씩 달라서 둘 다 받습니다. */
export type RrdPoint = {
  time: number;
  cpu?: number;
  mem?: number;
  memused?: number;
  maxmem?: number;
  memtotal?: number;
  netin?: number;
  netout?: number;
  diskread?: number;
  diskwrite?: number;
};

export type GuestKind = "qemu" | "lxc";
