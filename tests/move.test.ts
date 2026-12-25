/**
 * 动作空间的契约测试 —— 合法动作只有这里说了算，游戏与求解器共用。
 */

import { describe, expect, it } from "vitest";
import {
  applyMove,
  createState,
  legalMoves,
  remainingBudget,
  stepCost,
  type Level,
  type Move,
} from "../src/core/index.ts";

const level: Level = {
  id: "t-01",
  chapter: 0,
  title: "测试用 4×4 空场",
  rulesetVersion: "test",
  grid: { w: 4, h: 4 },
  walls: [],
  sources: [{ cell: { x: 0, y: 0 }, dir: 0, color: "red" }],
  targets: [{ cell: { x: 3, y: 3 }, color: "red" }],
  fixedPieces: [{ kind: "mirror", cell: { x: 1, y: 1 }, rotation: 0 }],
  budget: { mirrors: 1, prisms: 1, slits: 1 },
  par: 0,
  solution: [],
};

const placeMoves = (moves: Move[]): Move[] => moves.filter((m) => m.kind === "place");

describe("legalMoves", () => {
  it("空格 × 有配额的种类：4×4 去掉光源/目标/预置物 = 13 格 × 3 种", () => {
    const state = createState(level);
    const placements = placeMoves(legalMoves(level, state));
    // 13 格 × (mirror 1 + prism 1 + slit 1) = 39
    expect(placements).toHaveLength(39);
    // 每个动作的目标格都必须是盘内空格（不是墙/光源/目标/预置物）
    const blocked = new Set(
      [
        ...level.walls,
        ...level.sources.map((s) => s.cell),
        ...level.targets.map((t) => t.cell),
        ...level.fixedPieces.map((p) => p.cell),
      ].map((c) => `${c.x},${c.y}`),
    );
    const cells = placements.map((m) => (m.kind === "place" ? m.piece.cell : { x: -1, y: -1 }));
    expect(cells.every((c) => c.x >= 0 && c.y >= 0 && c.x < level.grid.w && c.y < level.grid.h)).toBe(true);
    expect(cells.every((c) => !blocked.has(`${c.x},${c.y}`))).toBe(true);
    const kinds = new Set(placements.map((m) => (m.kind === "place" ? m.piece.kind : "")));
    expect([...kinds].sort()).toEqual(["mirror", "prism", "slit"]);
  });

  it("预算用尽后不再给出该种类的摆放动作", () => {
    const s0 = createState(level);
    const s1 = applyMove(level, s0, { kind: "place", piece: { kind: "mirror", cell: { x: 2, y: 2 }, rotation: 0 } });
    expect(remainingBudget(level, s1.pieces).mirrors).toBe(0);
    const kinds = new Set(
      placeMoves(legalMoves(level, s1)).map((m) => (m.kind === "place" ? m.piece.kind : "")),
    );
    expect(kinds.has("mirror")).toBe(false);
    expect(kinds.has("slit")).toBe(true);
  });

  it("legalMoves 给出的每一步 applyMove 都能走通（两半闸门必须互洽）", () => {
    const s = createState(level);
    const moves = legalMoves(level, s);
    expect(moves.length).toBeGreaterThan(0);
    for (const m of moves) {
      expect(() => applyMove(level, s, m)).not.toThrow();
    }
  });

  it("已有物件只给转与回收；棱镜不出现 rotate", () => {
    const s = applyMove(level, createState(level), {
      kind: "place",
      piece: { kind: "prism", cell: { x: 2, y: 0 } },
    });
    const moves = legalMoves(level, s);
    expect(moves.some((m) => m.kind === "rotate")).toBe(false);
    expect(moves.some((m) => m.kind === "remove")).toBe(true);
  });

  it("非法动作一律抛错，绝不静默吞掉", () => {
    const s = createState(level);
    // 越界
    expect(() =>
      applyMove(level, s, { kind: "place", piece: { kind: "mirror", cell: { x: 9, y: 9 }, rotation: 0 } }),
    ).toThrow(/越界/);
    // 光源格
    expect(() =>
      applyMove(level, s, { kind: "place", piece: { kind: "mirror", cell: { x: 0, y: 0 }, rotation: 0 } }),
    ).toThrow(/不可摆放/);
    // 预置镜所在格
    expect(() =>
      applyMove(level, s, { kind: "place", piece: { kind: "slit", cell: { x: 1, y: 1 }, passColor: "red" } }),
    ).toThrow(/不可摆放/);
    // 转 / 回收不存在的格
    expect(() => applyMove(level, s, { kind: "rotate", cell: { x: 3, y: 0 } })).toThrow(/没有可操作的物件/);
    expect(() => applyMove(level, s, { kind: "remove", cell: { x: 3, y: 0 } })).toThrow(/没有可操作的物件/);
  });

  it("棱镜不可转：rotate 棱镜必须抛错，而不是静默扣 1 步", () => {
    const s = applyMove(level, createState(level), {
      kind: "place",
      piece: { kind: "prism", cell: { x: 2, y: 0 } },
    });
    expect(() => applyMove(level, s, { kind: "rotate", cell: { x: 2, y: 0 } })).toThrow(/棱镜不可转/);
    expect(s.steps).toBe(1); // 抛错不动状态
  });

  it("畸形数据进不来：rotation 非 0..3 整数、狭缝给白色都要抛", () => {
    const s = createState(level);
    expect(() =>
      applyMove(level, s, {
        kind: "place",
        piece: { kind: "mirror", cell: { x: 2, y: 0 }, rotation: 2.5 as 0 },
      }),
    ).toThrow(/0\.\.3 的整数/);
    expect(() =>
      applyMove(level, s, {
        kind: "place",
        piece: { kind: "slit", cell: { x: 2, y: 0 }, passColor: "white" as "red" },
      }),
    ).toThrow(/red\/green\/blue/);
  });
});

describe("计步口径", () => {
  it("摆 1 / 转 1 / 回收 0", () => {
    expect(stepCost({ kind: "place", piece: { kind: "mirror", cell: { x: 0, y: 0 }, rotation: 0 } })).toBe(1);
    expect(stepCost({ kind: "rotate", cell: { x: 0, y: 0 } })).toBe(1);
    expect(stepCost({ kind: "remove", cell: { x: 0, y: 0 } })).toBe(0);
  });

  it("转 4 下滑回原朝向，但花 4 步（口径只认操作次数）", () => {
    let s = applyMove(level, createState(level), {
      kind: "place",
      piece: { kind: "mirror", cell: { x: 2, y: 2 }, rotation: 0 },
    });
    for (let i = 0; i < 4; i++) s = applyMove(level, s, { kind: "rotate", cell: { x: 2, y: 2 } });
    const piece = s.pieces.find((p) => p.cell.x === 2 && p.cell.y === 2);
    expect(piece).toMatchObject({ kind: "mirror", rotation: 0 });
    expect(s.steps).toBe(5);
  });

  it("狭缝转一下轮换放行色", () => {
    let s = applyMove(level, createState(level), {
      kind: "place",
      piece: { kind: "slit", cell: { x: 2, y: 2 }, passColor: "red" },
    });
    s = applyMove(level, s, { kind: "rotate", cell: { x: 2, y: 2 } });
    expect(s.pieces[0]).toMatchObject({ kind: "slit", passColor: "green" });
  });

  it("回收不涨步数，也不留残渣", () => {
    let s = createState(level);
    s = applyMove(level, s, { kind: "place", piece: { kind: "mirror", cell: { x: 2, y: 2 }, rotation: 0 } });
    s = applyMove(level, s, { kind: "remove", cell: { x: 2, y: 2 } });
    expect(s.steps).toBe(1);
    expect(s.pieces).toHaveLength(0);
  });
});

describe("状态派生", () => {
  it("改状态会清空 lastTrace，避免读到过期判定", () => {
    const fake = { beams: [], hits: [], solved: true, assumed: "strict" } as const;
    const dirty = { ...createState(level), lastTrace: fake };
    const t = applyMove(level, dirty, {
      kind: "place",
      piece: { kind: "mirror", cell: { x: 2, y: 2 }, rotation: 0 },
    });
    expect(t.lastTrace).toBeNull();
  });
});
