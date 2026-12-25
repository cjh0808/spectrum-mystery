/**
 * 生成器 + 打分的契约测试。
 *
 * 方法论沿用妹妹作品的 simplay.js：「生成 → 模拟打分 → 排序 → 人工审」。
 * 所以生成器必须做到"造出来的关一定能过、par 一定被求解器证过、颜色暗规则一定能被把关"，
 * 否则 50 关就是靠目测凑数。
 */
import { describe, expect, it } from "vitest";
import type { Level, Move } from "../src/core/index.ts";
import { RULESET_VERSION, createState, isSolved, playMove, totalCost } from "../src/core/index.ts";
import { generateBatch, generateLevel, type GenSpec } from "../tools/lib/generate.ts";
import { scoreLevel } from "../tools/lib/score.ts";
import { solve } from "../tools/lib/solver.ts";

const cell = (x: number, y: number) => ({ x, y });

const spec = (over: Partial<GenSpec> = {}): GenSpec => ({
  chapter: 1,
  grid: { w: 5, h: 5 },
  budget: { mirrors: 2, prisms: 0, slits: 0 },
  maxPieces: 2,
  targetCount: 1,
  wallDensity: 0.15,
  seed: 20261225,
  ...over,
});

const replay = (level: Level, moves: readonly Move[]) => {
  let state = createState(level);
  for (const move of moves) state = playMove(level, state, move);
  return { solved: isSolved(state), steps: totalCost(moves) };
};

/** 从 20 个种子生成，收集非空关卡做批量断言 */
const sample = (count = 20): Level[] => {
  const out: Level[] = [];
  for (let i = 0; i < count; i++) {
    const level = generateLevel(spec({ seed: 1000 + i }));
    if (level !== null) out.push(level);
  }
  return out;
};

describe("generateLevel(): 构造出来的关必须能过", () => {
  it("同种子必须可复现（生成器要能重跑同一批关）", () => {
    const a = generateLevel(spec());
    const b = generateLevel(spec());
    expect(a).not.toBeNull();
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("至少能生成 12 关（20 个种子里），且规则版本写对", () => {
    const levels = sample();
    expect(levels.length).toBeGreaterThanOrEqual(12);
    for (const level of levels) expect(level.rulesetVersion).toBe(RULESET_VERSION);
  });

  it("每一关：求解器说 solvable、par 与关卡字段一致、solution 重放通关且步数 = par", () => {
    const levels = sample();
    for (const level of levels) {
      const r = solve(level);
      expect(r.solved, `${level.id} 求解器判无解`).toBe(true);
      expect(r.par, `${level.id} par 不一致`).toBe(level.par);
      const back = replay(level, level.solution);
      expect(back.solved, `${level.id} solution 已失效`).toBe(true);
      expect(back.steps, `${level.id} solution 步数不等于 par`).toBe(level.par);
    }
  });

  it("每一关：摆件数不超预算、不超过 maxPieces，墙体不压光源/目标/光斑", () => {
    for (const level of sample()) {
      const places = level.solution.filter((m) => m.kind === "place");
      expect(places.length).toBeLessThanOrEqual(2);
      for (const move of places) {
        if (move.kind !== "place") continue;
        const { kind, cell: at } = move.piece;
        if (kind === "mirror") expect(level.budget.mirrors).toBeGreaterThanOrEqual(1);
        if (kind === "prism") expect(level.budget.prisms).toBeGreaterThanOrEqual(1);
        if (kind === "slit") expect(level.budget.slits).toBeGreaterThanOrEqual(1);
        const onWall = level.walls.some((w) => w.x === at.x && w.y === at.y);
        expect(onWall).toBe(false);
        const onSource = level.sources.some((s) => s.cell.x === at.x && s.cell.y === at.y);
        expect(onSource).toBe(false);
      }
      // 墙必须真的挡光：墙格不在光源/目标上，且墙不落在解的光路上（否则解就失效了）
      for (const wall of level.walls) {
        const onSource = level.sources.some((s) => s.cell.x === wall.x && s.cell.y === wall.y);
        const onTarget = level.targets.some((t) => t.cell.x === wall.x && t.cell.y === wall.y);
        const onPiece = level.solution.some((m) => m.kind === "place" && m.piece.cell.x === wall.x && m.piece.cell.y === wall.y);
        expect(onSource || onTarget || onPiece, `${level.id} 墙压了关键格`).toBe(false);
      }
    }
  });

  it("不许生成 0 步直通关（那样没有谜题）", () => {
    for (const level of sample()) expect(level.par).toBeGreaterThan(0);
  });
});

describe("scoreLevel(): 打分与硬闸", () => {
  it("正常生成的关：可解、无颜色捷径、不拒绝", () => {
    for (const level of sample()) {
      const score = scoreLevel(level);
      expect(score.solvable).toBe(true);
      expect(score.par).toBe(level.par);
      expect(score.colorShortcut, `${level.id} 存在无视颜色的捷径`).toBe(false);
      expect(score.truncated, `${level.id} 求解截断`).toBe(false);
      expect(score.reasons).toEqual([]);
    }
  });

  it("颜色暗规则把关：绿光直打红靶的关，判为有颜色捷径", () => {
    // 光够得着但颜色不对：严格模式无解，无视颜色却有解 —— 这类关（若可解）就是暗规则被架空
    const level: Level = {
      id: "shortcut",
      chapter: 1,
      title: "shortcut",
      rulesetVersion: RULESET_VERSION,
      grid: { w: 5, h: 1 },
      walls: [],
      sources: [{ cell: cell(0, 0), dir: 0, color: "green" }],
      targets: [{ cell: cell(4, 0), color: "green" }],
      fixedPieces: [],
      budget: { mirrors: 0, prisms: 0, slits: 0 },
      par: 0,
      solution: [],
    };
    const score = scoreLevel(level);
    expect(score.solvable).toBe(true); // 严格模式其实能过（绿打绿）
    expect(score.colorShortcut).toBe(false);

    // 把靶改成红：严格无解，blind 有解 —— 这就是"捷径"
    const shortcut: Level = {
      ...level,
      targets: [{ cell: cell(4, 0), color: "red" }],
    };
    const s2 = scoreLevel(shortcut);
    expect(s2.solvable).toBe(false);
    expect(s2.colorShortcut).toBe(true);
    expect(s2.reasons.length).toBeGreaterThan(0);
  });
});

describe("generateBatch(): 生成 + 排序", () => {
  it("批量产出按难度降序排（par 优先，其次摆件数），且全部通过硬闸", () => {
    const batch = generateBatch(spec(), 6);
    expect(batch.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < batch.length; i++) {
      const prev = batch[i - 1]!;
      const cur = batch[i]!;
      const prevKey = (prev.score.par ?? 0) * 100 + prev.score.pieces;
      const curKey = (cur.score.par ?? 0) * 100 + cur.score.pieces;
      expect(prevKey).toBeGreaterThanOrEqual(curKey);
      expect(cur.score.reasons).toEqual([]);
    }
  });

  it("批量产出不许重复布局（同布局换种子/序号也算重复）", () => {
    const batch = generateBatch(spec(), 20);
    expect(batch.length).toBeGreaterThanOrEqual(10);
    const keys = batch.map((c) => {
      const l = c.level;
      const cellKey = (x: number, y: number) => `${x},${y}`;
      return JSON.stringify({
        walls: l.walls.map((w) => cellKey(w.x, w.y)).sort(),
        sources: l.sources.map((s) => `${cellKey(s.cell.x, s.cell.y)}|${s.dir}`).sort(),
        targets: l.targets.map((t) => `${cellKey(t.cell.x, t.cell.y)}|${t.color}`).sort(),
      });
    });
    expect(new Set(keys).size).toBe(keys.length);
  });
});
