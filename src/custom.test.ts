import { describe, expect, it } from "vitest";
import { checkTarget, isSafeUrl, parseHostPort } from "./custom";

describe("parseHostPort", () => {
  it("host:port", () => expect(parseHostPort("192.168.0.20:22")).toEqual({ host: "192.168.0.20", port: 22 }));
  it("IPv6 대괄호", () => expect(parseHostPort("[fe80::1]:8006")).toEqual({ host: "fe80::1", port: 8006 }));
  it("포트 범위 밖·형식 오류", () => {
    expect(parseHostPort("host:0")).toBeNull();
    expect(parseHostPort("host:70000")).toBeNull();
    expect(parseHostPort("host")).toBeNull();
    expect(parseHostPort(undefined)).toBeNull();
  });
});

describe("checkTarget", () => {
  it("점검 주소가 있으면 그것을", () => expect(checkTarget({ id: "a", name: "a", check: "h:445", url: "https://x" })).toEqual({ host: "h", port: 445 }));
  it("없으면 URL에서 (https 기본 443, 명시 포트 우선)", () => {
    expect(checkTarget({ id: "a", name: "a", url: "https://pve" })).toEqual({ host: "pve", port: 443 });
    expect(checkTarget({ id: "a", name: "a", url: "https://pve:8006/x" })).toEqual({ host: "pve", port: 8006 });
    expect(checkTarget({ id: "a", name: "a", url: "http://web" })).toEqual({ host: "web", port: 80 });
  });
  it("열 수 없는 주소는 점검 안 함", () => expect(checkTarget({ id: "a", name: "a", url: "smb://x" })).toBeNull());
});

describe("isSafeUrl", () => {
  it("http·https만", () => {
    expect(isSafeUrl("https://x")).toBe(true);
    expect(isSafeUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("file:///etc/passwd")).toBe(false);
  });
});
