/**
 * 工具链冒烟测试：证明 vitest + TypeScript + 路径解析是通的。
 * 它不测玩法（玩法代码还没写），只测"测试这东西本身能跑"。
 */

import { describe, expect, it } from "vitest";
import { DIRS, DIR_VECTOR } from "../src/core/types.ts";
import { COLOR_MIX, MAX_BOUNCES } from "../src/core/rules.ts";
import { PLACEHOLDER_LEVEL } from "../src/levels/manifest.ts";

describe("工具链", () => {
  it("四个方向都有单位向量", () => {
    expect(DIRS).toHaveLength(4);
    for (const d of DIRS) expect(DIR_VECTOR[d]).toHaveLength(2);
  });

  it("规则表已按 2026-12-25 的拍板落成数据", () => {
    expect(MAX_BOUNCES).toBe(24);
    expect(COLOR_MIX["green+red"]).toBe("yellow");
    expect(COLOR_MIX["blue+green+red"]).toBe("white");
  });

  it("占位关是可读的关卡数据", () => {
    expect(PLACEHOLDER_LEVEL.grid.w).toBeGreaterThan(0);
    expect(PLACEHOLDER_LEVEL.sources.length).toBeGreaterThan(0);
  });
});
