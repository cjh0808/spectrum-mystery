/**
 * 工具链冒烟测试：证明 vitest + TypeScript + 路径解析是通的，并锁住"占位契约"。
 * 它不测玩法；玩法契约在 tests/rules.test.ts 与 tests/move.test.ts。
 */

import { describe, expect, it } from "vitest";
import {
  DIRS,
  DIR_VECTOR,
  MAX_BOUNCES,
  RULESET_VERSION,
  mixColors,
  trace,
} from "../src/core/index.ts";
import { PLACEHOLDER_LEVEL } from "../src/levels/manifest.ts";

describe("工具链", () => {
  it("四个方向都有单位向量", () => {
    expect(DIRS).toHaveLength(4);
    for (const d of DIRS) expect(DIR_VECTOR[d]).toHaveLength(2);
  });

  it("规则版本已落成数据", () => {
    expect(RULESET_VERSION).toBe("2026-12-25.1");
    expect(MAX_BOUNCES).toBe(24);
    expect(mixColors(["red", "green"])).toBe("yellow");
  });

  it("trace 还是占位（填肉时这条测试要被替换成真判定用例）", () => {
    expect(() => trace(PLACEHOLDER_LEVEL, [])).toThrow(/TODO/);
  });

  it("占位关是可读的关卡数据", () => {
    expect(PLACEHOLDER_LEVEL.grid.w).toBeGreaterThan(0);
    expect(PLACEHOLDER_LEVEL.sources.length).toBeGreaterThan(0);
  });
});
