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

/** /nodes/{node}/qemu/{vmid}/status/current 중 메모리 관련 필드. */
export type VmStatus = {
  mem?: number;
  maxmem?: number;
  /** 풍선 목표 크기(바이트). 풍선 장치가 꺼져 있으면 없습니다. */
  balloon?: number;
  /** 풍선 드라이버가 알려 주는 게스트 안 메모리. 드라이버가 없으면 free_mem·total_mem이 빠집니다. */
  ballooninfo?: { actual?: number; max_mem?: number; total_mem?: number; free_mem?: number };
};

/** /nodes/{node}/disks/list — 물리 디스크와 SMART 요약. */
export type Disk = {
  devpath: string;
  type?: string;
  model?: string;
  serial?: string;
  vendor?: string;
  size?: number;
  /** PASSED · OK · UNKNOWN · FAILED 등 smartctl 결과 */
  health?: string;
  /** Proxmox가 보여 주는 Wearout 값 (SSD), 없으면 "N/A" */
  wearout?: number | string;
  rpm?: number;
  /** 쓰임새: LVM, ZFS, ext4, partitions … */
  used?: string;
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
