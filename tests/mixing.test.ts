import { describe, expect, it } from "vitest";
import { applyMove, createState, mixColors, trace, type Color, type Level } from "../src/core/index.ts";
import { generateBatch, generateLevel, type GenSpec } from "../tools/lib/generate.ts";
import { scoreLevel } from "../tools/lib/score.ts";

const base: GenSpec = {
  chapter: 3,
  grid: { w: 7, h: 7 },
  budget: { mirrors: 4, prisms: 1, slits: 0 },
  maxPieces: 5,
  seed: 20261226,
  sourceColors: ["white"],
  allowPrisms: 1,
  targetCount: 1,
  parRange: [2, 7],
  pieceRange: [2, 5],
  mixingTargets: 1,
  mixingColors: ["yellow"],
};

const replay = (level: Level) => {
  let state = createState(level);
  for (const move of level.solution) state = applyMove(level, state, move);
  return trace(level, state.pieces);
};

const isComposite = (c: Color) => c === "yellow" || c === "magenta" || c === "cyan";

describe("混色靶（两束光汇到同一格）", () => {
  it("能造出复合色靶的关，且重放时两束光真的叠在靶上", () => {
    const found: Level[] = [];
    for (let seed = 1; seed <= 40 && found.length < 4; seed += 1) {
      const level = generateLevel({ ...base, seed });
      if (level !== null) found.push(level);
    }
    expect(found.length, "40 个种子里至少要有 4 关混色").toBeGreaterThanOrEqual(4);
    for (const level of found) {
      const target = level.targets[0]!;
      expect(isComposite(target.color), `${level.id} 靶色 ${target.color}`).toBe(true);
      const result = replay(level);
      expect(result.solved, level.id).toBe(true);
      expect(mixColors(result.hits[0]!.landed), level.id).toBe(target.color);
      const landed = result.hits[0]!.landed;
      expect(landed.length, level.id).toBeGreaterThanOrEqual(2);
      expect(mixColors(landed), level.id).toBe(target.color);
    }
  });

  it("混色关的最优解必须含棱镜（白束自己在色盲模式下够得到靶，不算承重证据）", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40 && checked < 2; seed += 1) {
      const level = generateLevel({ ...base, seed });
      if (level === null) continue;
      let state = createState(level);
      for (const move of level.solution) state = applyMove(level, state, move);
      expect(state.pieces.some((p) => p.kind === "prism"), `${level.id} 最优解缺棱镜`).toBe(true);
      // 忽略颜色后棱镜不再分光：能落到靶上的只可能是白（或根本落不到），不可能是复合色
      const blind = trace(level, state.pieces, { ignoreColor: true });
      const landed = blind.hits[0]?.landed ?? [];
      expect(landed.every((c) => c === "white"), `${level.id} 色盲模式落了 ${landed.join(",")}`).toBe(true);
      expect(scoreLevel(level, { maxCost: level.par }).solvable, level.id).toBe(true);
      checked += 1;
    }
    expect(checked, "至少要有 2 关混色").toBe(2);
  });

  it("不开 mixingTargets 时不会产出复合色靶（基线不回归）", () => {
    const batch = generateBatch({ ...base, mixingTargets: 0, mixingColors: [] }, 6);
    expect(batch.length).toBeGreaterThan(0);
    for (const c of batch) {
      for (const t of c.level.targets) {
        expect(["red", "green", "blue", "white"]).toContain(t.color);
      }
    }
  });
});
