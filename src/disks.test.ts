import { describe, expect, it } from "vitest";
import { diskHealth, diskWarnings } from "./disks";

describe("diskHealth", () => {
  it("PASSED·OK는 정상 (대소문자·공백 무시)", () => {
    expect(diskHealth({ health: "PASSED" })).toBe("good");
    expect(diskHealth({ health: " ok " })).toBe("good");
  });
  it("모르는 값은 판정 안 함", () => {
    expect(diskHealth({ health: "UNKNOWN" })).toBe("unknown");
    expect(diskHealth({})).toBe("unknown");
  });
  it("그 밖의 값은 문제", () => {
    expect(diskHealth({ health: "FAILED" })).toBe("bad");
    expect(diskHealth({ health: "FAILING_NOW" })).toBe("bad");
  });
});

describe("diskWarnings", () => {
  it("문제 디스크만 경고", () => {
    expect(
      diskWarnings([
        { devpath: "/dev/sda", model: "ST4000", health: "FAILED" },
        { devpath: "/dev/nvme0n1", health: "PASSED" },
        { devpath: "/dev/sdc", health: "UNKNOWN" },
      ]),
    ).toEqual(["디스크 /dev/sda ST4000 SMART FAILED"]);
  });
});
