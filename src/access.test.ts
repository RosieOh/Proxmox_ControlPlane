import { describe, expect, it } from "vitest";
import type { Resource } from "./api";
import { sshCommand, webConsoleUrl } from "./access";

describe("webConsoleUrl", () => {
  it("VM은 웹 UI의 콘솔 탭(kvmtab=console)", () => {
    const g = { id: "qemu/101", type: "qemu", vmid: 101 } as Resource;
    expect(webConsoleUrl("https://pve:8006/", "pve", g)).toBe("https://pve:8006/#v1:0:=qemu%2F101:4:::::8::");
  });
  it("컨테이너는 lxctab=consolejs", () => {
    const g = { id: "lxc/110", type: "lxc", vmid: 110 } as Resource;
    expect(webConsoleUrl("https://pve:8006", "pve", g)).toBe("https://pve:8006/#v1:0:=lxc%2F110:4::::::=consolejs:");
  });
});

describe("sshCommand", () => {
  it("별칭만", () => expect(sshCommand({ ssh: "dev" })).toBe("ssh dev"));
  it("포트와 접속 후 명령", () => expect(sshCommand({ ssh: "pve", port: 2222, cmd: "pct enter 110" })).toBe("ssh -p 2222 -t pve 'pct enter 110'"));
  it("대상이 없으면 없음", () => expect(sshCommand({ rdp: "x" })).toBeUndefined());
});
