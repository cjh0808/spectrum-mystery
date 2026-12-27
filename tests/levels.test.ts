import { describe, expect, it } from "vitest";
import { applyMove, createState, RULESET_VERSION, trace } from "../src/core/index.ts";
import { GENERATED_LEVELS } from "../src/levels/levels.generated.ts";
import { CHAPTERS } from "../src/levels/manifest.ts";
import { CHAPTER_DEFS } from "../tools/lib/intents.ts";
import { scoreLevel } from "../tools/lib/score.ts";
import { solve } from "../tools/lib/solver.ts";

/** 每关的设计意图：唯一源 tools/lib/intents.ts（docs/01 §5） */
const intentOf = (level: (typeof GENERATED_LEVELS)[number]) =>
  CHAPTER_DEFS[level.chapter - 1]!.intents[Number(level.id.split("-")[1]) - 1]!;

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

  // 这两项要连跑 50 关的最优性反证 / 色盲求解，默认 5s 超时在负载下会崩（实测 5.1s+），显式放宽
  //
  // 反证口径（2026-12-27 修 fail-open）：光看 `solved !== true` 不够——撞 maxNodes 提前收手时
  // solved 也是 false，等于"没证完"被当成"已证"。所以连 hitNodeLimit 一起断言：
  // 截断 = 红灯，逼未来的人提高预算或改算法，而不是让绿灯替未证状态背书。
  it("par 是求解器验证过的最优值：par-1 步不可解（截断即失败）", { timeout: 120_000 }, () => {
    for (const level of GENERATED_LEVELS) {
      if (level.par <= 1) continue;
      const cheaper = solve(level, { maxCost: level.par - 1, maxNodes: 200_000 });
      expect(cheaper.solved, `${level.id} 应在 ${level.par - 1} 步内无解`).not.toBe(true);
      expect(
        cheaper.hitNodeLimit,
        `${level.id} 的反证撞了节点上限 —— 绿灯不等于已证`,
      ).toBe(false);
    }
  });

  it("每关 par 与意图偏差 ≤1、摆件按类别不超预算", () => {
    for (const level of GENERATED_LEVELS) {
      const intent = intentOf(level);
      expect(Math.abs(level.par - intent.par), `${level.id} 意图 ${intent.par}`).toBeLessThanOrEqual(1);
      // 直接按终局 pieces 分类统计
      let state = createState(level);
      for (const move of level.solution) state = applyMove(level, state, move);
      const counts = { mirror: 0, prism: 0, slit: 0 };
      for (const piece of state.pieces) counts[piece.kind] += 1;
      expect(counts.mirror, level.id).toBeLessThanOrEqual(level.budget.mirrors);
      expect(counts.prism, level.id).toBeLessThanOrEqual(level.budget.prisms);
      expect(counts.slit, level.id).toBeLessThanOrEqual(level.budget.slits);
      for (const m of level.solution) {
        expect(["place", "rotate", "remove"], level.id).toContain(m.kind);
      }
    }
  });

  it("布局跨关不重复（墙/源/靶/预置物指纹唯一）", () => {
    const keys = GENERATED_LEVELS.map((l) =>
      JSON.stringify([l.walls, l.sources, l.targets, l.fixedPieces]),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  // 2026-12-26 决定：狭缝从工具条下线（成本与镜面打平、50 关实测没上场，见 docs/04 §6）。
  // 玩法入口关掉了，关卡里就不该再出现狭缝预算——否则玩家看到配额却无处可摆。
  it("本版不开放狭缝：50 关的 slits 预算必须全为 0，预置物里也不许藏狭缝", () => {
    for (const level of GENERATED_LEVELS) {
      expect(level.budget.slits, level.id).toBe(0);
      expect(level.fixedPieces.some((p) => p.kind === "slit"), level.id).toBe(false);
    }
  });

  // 预置装置是"关卡给的"，玩家既不能摆也不能收：这些关的玩家棱镜预算必须为 0，
  // 分叉/换色全靠关卡自带的那片棱镜（solution 里因此不会有 remove）。
  // 1-9/1-10 是"白→黄/洋红"的教学演示；5-10 是收官关的"白→红"走廊嵌镜。
  it("预置棱镜：只有 1-9/1-10/5-10 带，且这些关的玩家棱镜预算为 0", () => {
    const premade = GENERATED_LEVELS.filter((l) => l.fixedPieces.some((p) => p.kind === "prism"));
    expect(premade.map((l) => l.id)).toEqual(["1-9", "1-10", "5-10"]);
    for (const level of premade) {
      expect(level.budget.prisms, level.id).toBe(0);
      expect(level.solution.some((m) => m.kind === "remove"), level.id).toBe(false);
    }
    for (const level of GENERATED_LEVELS.filter((l) => l.chapter === 1)) {
      expect(level.budget.prisms, level.id).toBe(0);
    }
  });

  // 布局指纹放过"装饰墙不同、解法逐字节相同"的换皮关（5-1 与 5-5 曾经如此），
  // 所以另立解指纹：同一套动作序列只许出场一次。
  it("解不重复：没有任何两关共用同一套解法", () => {
    const bySolution = new Map<string, string[]>();
    for (const level of GENERATED_LEVELS) {
      const key = JSON.stringify(level.solution);
      bySolution.set(key, [...(bySolution.get(key) ?? []), level.id]);
    }
    const dup = [...bySolution.values()].filter((ids) => ids.length > 1);
    expect(dup.map((ids) => ids.join("="))).toEqual([]);
  });

  it("第 2 章起颜色必须承重（忽略颜色规则不可解），第 4 章起必须有墙", { timeout: 180_000 }, () => {
    const walledInChapter: Record<number, number> = {};
    const BASIC: readonly string[] = ["red", "green", "blue", "white"];
    for (const level of GENERATED_LEVELS) {
      const index = Number(level.id.split("-")[1]);
      // 颜色承重闸只对单色靶关生效；混色关（复合色靶）不能用 ignoreColor 闸验收（docs/03 §10.5）
      const composite = level.targets.some((t) => !BASIC.includes(t.color));
      if (level.chapter >= 2 && level.budget.prisms > 0 && !composite) {
        const score = scoreLevel(level, { maxCost: level.par });
        expect(score.reasons, level.id).toEqual([]);
        expect(score.colorRequired, level.id).toBe(true);
        expect(score.blindSolved, level.id).toBe(false);
      }
      // 复合色靶关：靶色必须服从设计意图（不许生成器静默换色），且没棱镜不可解
      if (composite) {
        const wanted = intentOf(level).mixing ?? [];
        for (const t of level.targets) {
          if (!BASIC.includes(t.color)) {
            expect(wanted, `${level.id} 靶色 ${t.color} 不在意图 ${wanted.join(",")} 里`).toContain(t.color);
          }
        }
        expect(scoreLevel(level, { maxCost: level.par }).prismRequired, `${level.id} 没棱镜也能通`).toBe(true);
      }
      if (level.chapter >= 4) {
        expect(level.walls.length, `${level.id} 墙数`).toBeGreaterThan(0);
      }
      if (level.walls.length > 0) walledInChapter[level.chapter] = (walledInChapter[level.chapter] ?? 0) + 1;
      expect(index, level.id).toBeGreaterThanOrEqual(1);
    }
    // 第 2/3 章的墙是装饰性引入：至少一半关卡带墙
    expect(walledInChapter[2] ?? 0, "第 2 章带墙关数").toBeGreaterThanOrEqual(5);
    expect(walledInChapter[3] ?? 0, "第 3 章带墙关数").toBeGreaterThanOrEqual(5);
    expect(walledInChapter[4], "第 4 章带墙关数").toBe(10);
    expect(walledInChapter[5], "第 5 章带墙关数").toBe(10);
  });
});
