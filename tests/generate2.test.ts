/**
 * 生成器 v2 契约测试：棱镜 / 狭缝 / 多目标 / 彩色目标 / 区间约束 / 颜色规则承重。
 *
 * v2 的动机（docs/01 难度曲线草案）：第 2 章要"白光源 + 棱镜分色"，第 3 章要"忽略颜色必须不可解"，
 * 第 4~5 章要多目标与零冗余。生成器必须能直接产出这些，否则难度曲线只能手摆——那就退回目测了。
 */
import { describe, expect, it } from "vitest";
import type { Level, Move } from "../src/core/index.ts";
import { createState, isSolved, playMove, totalCost } from "../src/core/index.ts";
import { generateBatch, generateLevel, type GenSpec } from "../tools/lib/generate.ts";
import { scoreLevel } from "../tools/lib/score.ts";

const spec = (over: Partial<GenSpec> = {}): GenSpec => ({
  chapter: 2,
  grid: { w: 5, h: 5 },
  budget: { mirrors: 2, prisms: 1, slits: 1 },
  maxPieces: 3,
  targetCount: 1,
  wallDensity: 0,
  seed: 777,
  ...over,
});

const replay = (level: Level, moves: readonly Move[]) => {
  let state = createState(level);
  for (const move of moves) state = playMove(level, state, move);
  return { solved: isSolved(state), steps: totalCost(moves) };
};

/** 从 n 个种子生成，收集非空关卡 */
const sample = (s: GenSpec, n = 12): Level[] => {
  const out: Level[] = [];
  for (let i = 0; i < n; i++) {
    const level = generateLevel({ ...s, seed: 4000 + i });
    if (level !== null) out.push(level);
  }
  return out;
};

const kinds = (level: Level) => level.solution.filter((m): m is Extract<Move, { kind: "place" }> => m.kind === "place").map((m) => m.piece.kind);

describe("棱镜：白光进棱镜才分色", () => {
  it("白光源 + 棱镜预算：产出带非光源色目标、且解里真的摆了棱镜", () => {
    const levels = sample(spec({ sourceColors: ["white"], preferExtraColors: true, allowPrisms: 1 }));
    expect(levels.length).toBeGreaterThanOrEqual(4);
    // preferExtraColors 只是"尽量"：白光源下靶仍可能落在 white/red 端点，所以只要求"多数关用了分色"
    const split = levels.filter((l) => ["green", "blue"].includes(l.targets[0]!.color));
    expect(split.length).toBeGreaterThanOrEqual(2);
    for (const level of levels) {
      expect(level.sources[0]!.color).toBe("white");
      if (["green", "blue"].includes(level.targets[0]!.color)) expect(kinds(level)).toContain("prism");
      const back = replay(level, level.solution);
      expect(back.solved, `${level.id} solution 已失效`).toBe(true);
      expect(back.steps).toBe(level.par);
    }
  });

  it("预算为 0 时 allowPrisms 再大也不会凭空产出棱镜（测 clamp）", () => {
    for (const level of sample(spec({ budget: { mirrors: 2, prisms: 0, slits: 0 }, maxPieces: 2, allowPrisms: 2 }))) {
      expect(kinds(level)).not.toContain("prism");
    }
  });
});

describe("狭缝：预算与产出（承重场景待多光路构造）", () => {
  it("给了狭缝预算仍只产合法关；预算为 0 时绝不出现狭缝", () => {
    const levels = sample(spec({ sourceColors: ["white"], allowPrisms: 1, allowSlits: 1, preferExtraColors: true }), 20);
    expect(levels.length).toBeGreaterThanOrEqual(3);
    for (const level of levels) {
      expect(level.par).toBeGreaterThanOrEqual(1);
      expect(replay(level, level.solution).solved).toBe(true); // 最优解重放必须通关
    }
    // 狭缝当前只在构造期作为"滤色装饰"出现，最优解很难必须用它（见 docs/03 §10），
    // 因此这里只测"预算为 0 时不会凭空出现狭缝"这条硬边界。
    for (const level of sample(spec({ budget: { mirrors: 2, prisms: 1, slits: 0 }, allowPrisms: 1, maxPieces: 3 }), 20)) {
      expect(kinds(level)).not.toContain("slit");
    }
  });
});

describe("多目标与区间约束", () => {
  it("双目标：颜色互不相同，且逐条重放通关", () => {
    const levels = sample(spec({ sourceColors: ["white"], targetCount: 2, distinctTargetColors: true, allowPrisms: 1, maxPieces: 3 }), 20);
    expect(levels.length).toBeGreaterThanOrEqual(2);
    for (const level of levels) {
      expect(level.targets.length).toBe(2);
      expect(new Set(level.targets.map((t) => t.color)).size).toBe(2);
      expect(replay(level, level.solution).solved).toBe(true);
    }
  });

  it("parRange / pieceRange 必须被遵守（设计意图区间，不许越界交付）", () => {
    const levels = sample(spec({ parRange: [3, 6], pieceRange: [2, 3], budget: { mirrors: 3, prisms: 0, slits: 0 } }), 20);
    expect(levels.length).toBeGreaterThanOrEqual(2);
    for (const level of levels) {
      expect(level.par).toBeGreaterThanOrEqual(3);
      expect(level.par).toBeLessThanOrEqual(6);
      const pieces = level.solution.filter((m) => m.kind === "place").length;
      expect(pieces).toBeGreaterThanOrEqual(2);
      expect(pieces).toBeLessThanOrEqual(3);
    }
  });

  it("requireColorGate：严格可解、而颜色机制放行后**被证**不可解", () => {
    const levels = sample(spec({ sourceColors: ["red"], allowPrisms: 1, preferExtraColors: true, requireColorGate: true }), 20);
    expect(levels.length).toBeGreaterThanOrEqual(2);
    for (const level of levels) {
      const score = scoreLevel(level);
      expect(score.colorRequired, `${level.id} 颜色规则没承重`).toBe(true);
      expect(score.colorTie, `${level.id} 存在同价色盲解`).toBe(false);
      expect(score.reasons).toEqual([]);
    }
  });
});

describe("回归：v1 行为不变", () => {
  it("默认参数（红光 + 镜子）仍能批量产出且去重", () => {
    const batch = generateBatch(spec({ chapter: 1, budget: { mirrors: 2, prisms: 0, slits: 0 }, maxPieces: 2, wallDensity: 0.15 }), 10);
    expect(batch.length).toBeGreaterThanOrEqual(8);
    for (const c of batch) expect(c.score.reasons).toEqual([]);
  });
});
