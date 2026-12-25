import { describe, expect, it } from "vitest";
import { applyMove, createState, RULESET_VERSION, trace } from "../src/core/index.ts";
import { GENERATED_LEVELS } from "../src/levels/levels.generated.ts";
import { CHAPTERS } from "../src/levels/manifest.ts";
import { scoreLevel } from "../tools/lib/score.ts";

/** docs/01 §1 的每章 par 区间（曲线校准前先当硬约束） */
const PAR_RANGE: readonly (readonly [number, number])[] = [
  [2, 4],
  [2, 5],
  [2, 5],
  [2, 6],
  [1, 6],
];

const stepsOf = (level: (typeof GENERATED_LEVELS)[number]): number =>
  level.solution.reduce((sum, m) => sum + (m.kind === "remove" ? 0 : 1), 0);

describe("50 关产出", () => {
  it("共 50 关，五章各 10 关，id 章-关", () => {
    expect(GENERATED_LEVELS).toHaveLength(50);
    expect(CHAPTERS).toHaveLength(5);
    for (const [i, chapter] of CHAPTERS.entries()) {
      expect(chapter, `第 ${i + 1} 章`).toHaveLength(10);
    }
    const ids = GENERATED_LEVELS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const level of GENERATED_LEVELS) {
      expect(level.id.startsWith(`${level.chapter}-`), level.id).toBe(true);
    }
  });

  it("每关：ruleset 一致、解可重放通关、步数等于 par", () => {
    expect(GENERATED_LEVELS.length).toBeGreaterThan(0);
    for (const level of GENERATED_LEVELS) {
      expect(level.rulesetVersion, level.id).toBe(RULESET_VERSION);
      expect(level.par, level.id).toBeGreaterThan(0);
      let state = createState(level);
      for (const move of level.solution) state = applyMove(level, state, move);
      const result = trace(level, state.pieces);
      expect(result.solved, level.id).toBe(true);
      expect(stepsOf(level), level.id).toBe(level.par);
    }
  });

  it("每关 par 落在本章曲线区间，且摆件不超过预算", () => {
    for (const level of GENERATED_LEVELS) {
      const [lo, hi] = PAR_RANGE[level.chapter - 1] ?? [1, 20];
      expect(level.par, level.id).toBeGreaterThanOrEqual(lo);
      expect(level.par, level.id).toBeLessThanOrEqual(hi);
      const places = level.solution.filter((m) => m.kind === "place");
      expect(places.length, level.id).toBeLessThanOrEqual(level.budget.mirrors + level.budget.prisms);
      for (const m of level.solution) {
        expect(["place", "rotate", "remove"], level.id).toContain(m.kind);
      }
    }
  });

  it("第 3 章 4 关起颜色必须承重（忽略颜色规则不可解）", () => {
    const gated = GENERATED_LEVELS.filter((l) => l.chapter === 3 && Number(l.id.split("-")[1]) >= 4);
    expect(gated.length).toBe(7);
    for (const level of gated) {
      expect(level.par, level.id).toBeDefined();
      const score = scoreLevel(level, { maxCost: level.par });
      expect(score.reasons, level.id).toEqual([]);
      expect(score.colorRequired, level.id).toBe(true);
    }
  });
});
