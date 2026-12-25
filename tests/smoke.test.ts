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
    expect(RULESET_VERSION).toBe("2026-12-25.2");
    expect(MAX_BOUNCES).toBe(24);
    expect(mixColors(["red", "green"])).toBe("yellow");
  });

  it("trace 已实现：占位关能出判定，hits 与 targets 一一对应", () => {
    const r = trace(PLACEHOLDER_LEVEL, []);
    expect(r.hits).toHaveLength(PLACEHOLDER_LEVEL.targets.length);
    expect(r.assumed).toBe("strict");
    expect(typeof r.solved).toBe("boolean");
  });

  it("占位关过得了 schema 校验（生成器产出的每一关都要过这一关）", () => {
    const L = PLACEHOLDER_LEVEL;
    const inGrid = (c: { x: number; y: number }): boolean =>
      c.x >= 0 && c.y >= 0 && c.x < L.grid.w && c.y < L.grid.h;
    expect(L.rulesetVersion).toBe(RULESET_VERSION);
    expect(inGrid(L.sources[0]!.cell)).toBe(true);
    expect(L.targets.every((t) => inGrid(t.cell))).toBe(true);
    expect(L.fixedPieces.every((p) => inGrid(p.cell))).toBe(true);
    for (const v of Object.values(L.budget)) expect(v).toBeGreaterThanOrEqual(0);
    // 预置物不许压在墙 / 光源 / 目标上
    const occupied = [...L.walls, ...L.sources.map((s) => s.cell), ...L.targets.map((t) => t.cell)];
    for (const p of L.fixedPieces) {
      expect(occupied.some((c) => c.x === p.cell.x && c.y === p.cell.y)).toBe(false);
    }
  });
});
