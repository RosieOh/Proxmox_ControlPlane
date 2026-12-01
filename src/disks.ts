import type { Disk } from "./api";

/** SMART 결과가 이 값이면 정상 (Proxmox는 ATA는 PASSED, NVMe·SCSI는 OK로 줍니다). */
const GOOD = new Set(["PASSED", "OK"]);
/** 판정할 수 없는 값 — 경고하지 않습니다 (USB 디스크·RAID 컨트롤러 뒤 등). */
const UNKNOWN = new Set(["", "UNKNOWN", "N/A"]);

export type DiskHealth = "good" | "bad" | "unknown";

export function diskHealth(d: Pick<Disk, "health">): DiskHealth {
  const h = (d.health ?? "").trim().toUpperCase();
  if (GOOD.has(h)) return "good";
  if (UNKNOWN.has(h)) return "unknown";
  return "bad";
}

export function diskName(d: Pick<Disk, "devpath" | "model">): string {
  return [d.devpath, d.model].filter(Boolean).join(" ");
}

/** 상태 판단에 쓸 경고 문장. */
export function diskWarnings(disks?: Disk[]): string[] {
  return (disks ?? []).filter((d) => diskHealth(d) === "bad").map((d) => `디스크 ${diskName(d)} SMART ${d.health}`);
}

export const DISK_KIND: Record<string, string> = { hdd: "HDD", ssd: "SSD", nvme: "NVMe", usb: "USB" };
