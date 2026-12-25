/**
 * 规则表的契约测试 —— 这些是判定的"事实"，改一条就要改这里（而不是改断言去迁就代码）。
 */

import { describe, expect, it } from "vitest";
import {
  MAX_BEAMS,
  MAX_BOUNCES,
  RULESET_VERSION,
  TRACE_STEPS,
  mixColors,
  nextSlitColor,
  orientOf,
  reflect,
  rotateCW,
  rotationOf,
  MIRROR_ORDER,
  type Dir,
  type MirrorOrient,
} from "../src/core/index.ts";

describe("镜面朝向与旋转", () => {
  it("rotateCW 按 / -> — -> \\ -> | 循环（点一下 45°），四次回原位", () => {
    let r = rotationOf("/");
    const seen = [orientOf(r)];
    for (let i = 0; i < 3; i++) {
      r = rotateCW(r);
      seen.push(orientOf(r));
    }
    expect(seen).toEqual([...MIRROR_ORDER]);
    expect(orientOf(rotateCW(r))).toBe("/");
  });

  it("字符与档位互转无损", () => {
    for (const orient of MIRROR_ORDER) {
      expect(orientOf(rotationOf(orient))).toBe(orient);
    }
  });
});

describe("反射表", () => {
  it("全部 16 组合与契约表一致", () => {
    const table: Record<MirrorOrient, Record<Dir, Dir>> = {
      "/": { 0: 3, 1: 2, 2: 1, 3: 0 },
      "\\": { 0: 1, 1: 0, 2: 3, 3: 2 },
      "—": { 0: 0, 1: 3, 2: 2, 3: 1 },
      "|": { 0: 2, 1: 1, 2: 0, 3: 3 },
    };
    for (const orient of MIRROR_ORDER) {
      for (const dir of [0, 1, 2, 3] as Dir[]) {
        expect(reflect(dir, orient)).toBe(table[orient][dir]);
      }
    }
  });

  it("斜镜对称：反射两次回到原方向", () => {
    for (const orient of ["/", "\\", "—", "|"] as MirrorOrient[]) {
      for (const dir of [0, 1, 2, 3] as Dir[]) {
        const once = reflect(dir, orient);
        expect(once).not.toBeNull();
        expect(reflect(once as Dir, orient)).toBe(dir);
      }
    }
  });
});

describe("叠色表", () => {
  it("单色返回自身，重复色去重", () => {
    expect(mixColors(["red"])).toBe("red");
    expect(mixColors(["red", "red"])).toBe("red");
  });

  it("单色非原色返回自身（白光打白目标必须成立）", () => {
    expect(mixColors(["white"])).toBe("white");
    expect(mixColors(["yellow"])).toBe("yellow");
  });

  it("双色与三色按表合成", () => {
    expect(mixColors(["red", "green"])).toBe("yellow");
    expect(mixColors(["green", "red"])).toBe("yellow"); // 顺序无关
    expect(mixColors(["red", "blue"])).toBe("magenta");
    expect(mixColors(["green", "blue"])).toBe("cyan");
    expect(mixColors(["red", "green", "blue"])).toBe("white");
  });

  it("非法组合返回 null（视为不匹配），不抛异常", () => {
    expect(mixColors([])).toBeNull();
    expect(mixColors(["red", "yellow"])).toBeNull();
    expect(mixColors(["white", "red"])).toBeNull();
    expect(mixColors(["cyan", "blue"])).toBeNull();
  });
});

describe("狭缝轮换", () => {
  it("红 -> 绿 -> 蓝 -> 红", () => {
    const a = nextSlitColor("red");
    const b = nextSlitColor(a);
    expect([a, b, nextSlitColor(b)]).toEqual(["green", "blue", "red"]);
  });
});

describe("规则版本与硬上限", () => {
  it("版本号与文档同步（改规则必须升版本）", () => {
    expect(RULESET_VERSION).toBe("2026-12-25.2");
  });

  it("三个上限都在防爆炸的位置", () => {
    expect(MAX_BOUNCES).toBe(24);
    expect(MAX_BEAMS).toBe(64);
    expect(TRACE_STEPS).toBe(4096);
  });
});
