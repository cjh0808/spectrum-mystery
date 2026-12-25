/**
 * 求解器契约测试：`tools/lib/solver.ts` 的 solve()。
 *
 * 求解器的用途（v3 起点）：
 *   1. 判定"这一关有没有解、最少几步"（par 靠算，不靠手填）
 *   2. 生成器批量产出候选关后做"生成→模拟打分→排序"里的模拟打分
 *   3. 无视颜色的第二把尺子（colorblind 可解性）也由它算
 *
 * 语义与 docs/03_判定契约.md 保持一致：
 *   - 动作用 Move（place | rotate | remove），步价 place=1、rotate=1、remove=0
 *   - 求解器产出的 `moves` 只能含 place 与 rotate（remove 只存在于玩家手贱路径）
 *   - 镜面初始摆放朝向恒为 rotation 0，要转到位要付 rotate 的步价
 *   - 预算（budget）是硬上限：超出预算的摆法一律不合法
 */
import { describe, expect, it } from "vitest";
import type { Level } from "../src/core/index.ts";
import { RULESET_VERSION, createState, isSolved, playMove, totalCost } from "../src/core/index.ts";
import { solve } from "../tools/lib/solver.ts";

const cell = (x: number, y: number) => ({ x, y });

const base = (over: Partial<Level>): Level => ({
  id: "solver-fixture",
  chapter: 0,
  title: "solver",
  rulesetVersion: RULESET_VERSION,
  grid: { w: 5, h: 3 },
  walls: [],
  sources: [{ cell: cell(0, 1), dir: 0, color: "red" }],
  targets: [{ cell: cell(4, 1), color: "red" }],
  fixedPieces: [],
  budget: { mirrors: 2, prisms: 1, slits: 1 },
  par: 0,
  solution: [],
  ...over,
});

/** 把求解器给的 moves 真跑一遍，返回是否通关与总步数 */
const replay = (level: Level, moves: readonly Move[]) => {
  let state = createState(level);
  for (const move of moves) state = playMove(level, state, move);
  return { solved: isSolved(state), steps: totalCost(moves), state };
};

type Move = NonNullable<Awaited<ReturnType<typeof solve>>["moves"]>[number];

describe("solve(): 基本判定", () => {
  it("直通关：不用摆任何东西，par = 0", () => {
    const level = base({});
    const r = solve(level);
    expect(r.solved).toBe(true);
    expect(r.par).toBe(0);
    expect(r.moves).toEqual([]);
    expect(r.beams).toBeGreaterThan(0);
  });

  it("单镜关：光源(0,1)东 → 镜 '/' 在(2,1) 折北 → 目标(2,0)，par = 1", () => {
    const level = base({ targets: [{ cell: cell(2, 0), color: "red" }] });
    const r = solve(level);
    expect(r.solved).toBe(true);
    expect(r.par).toBe(1);
    expect(r.moves).toEqual([{ kind: "place", piece: { kind: "mirror", cell: cell(2, 1), rotation: 0 } }]);
  });

  it("转弯镜关：光源(0,1)东 → 镜 '\\' 在(2,1) 折南 → 目标(2,2)，要转 2 次，par = 3", () => {
    const level = base({ targets: [{ cell: cell(2, 2), color: "red" }] });
    const r = solve(level);
    expect(r.solved).toBe(true);
    expect(r.par).toBe(3);
    expect(r.moves).toHaveLength(3);
    expect(r.moves![0]).toEqual({
      kind: "place",
      piece: { kind: "mirror", cell: cell(2, 1), rotation: 0 },
    });
    expect(r.moves!.filter((m) => m.kind === "rotate")).toHaveLength(2);
    const back = replay(level, r.moves!);
    expect(back.solved).toBe(true);
    expect(back.steps).toBe(r.par);
  });

  it("棱镜关：白光东 → 棱镜(2,1) 红直行 → 红靶(4,1)，par = 1", () => {
    const level = base({
      sources: [{ cell: cell(0, 1), dir: 0, color: "white" }],
      targets: [{ cell: cell(4, 1), color: "red" }],
    });
    const r = solve(level);
    expect(r.solved).toBe(true);
    expect(r.par).toBe(1);
    // 光路上任何一格摆棱镜都能 1 步通关（(1,1)/(2,1)/(3,1) 等价），
    // 所以这里只锁"一步、且是摆棱镜、且真能通关"，不把落格写死。
    expect(r.moves).toHaveLength(1);
    expect(r.moves![0].kind).toBe("place");
    expect(replay(level, r.moves!).solved).toBe(true);
  });

  it("墙挡住、没有可摆的格子 → 无解，par 为 null", () => {
    const level = base({
      grid: { w: 5, h: 1 },
      targets: [{ cell: cell(0, 0), color: "red" }],
      walls: [cell(1, 0), cell(2, 0), cell(3, 0), cell(4, 0)],
    });
    const r = solve(level);
    expect(r.solved).toBe(false);
    expect(r.par).toBeNull();
    expect(r.moves).toBeNull();
  });

  it("预算不够 → 无解（镜面预算 0 的转弯关）", () => {
    const level = base({
      targets: [{ cell: cell(2, 2), color: "red" }],
      budget: { mirrors: 0, prisms: 1, slits: 1 },
    });
    const r = solve(level);
    expect(r.solved).toBe(false);
    expect(r.par).toBeNull();
  });

  it("与 trace 判定同源：求解器说解的关，playMove 真跑一遍必须通关", () => {
    const level = base({ targets: [{ cell: cell(2, 0), color: "red" }] });
    const r = solve(level);
    expect(r.solved).toBe(true);
    expect(replay(level, r.moves!).solved).toBe(true);
  });
});

describe("solve(): 上限与剪枝", () => {
  it("maxCost 挡住更贵的解：单镜关限 0 步 → 判无解且标记 truncated", () => {
    const level = base({ targets: [{ cell: cell(2, 0), color: "red" }] });
    const r = solve(level, { maxCost: 0 });
    expect(r.solved).toBe(false);
    expect(r.par).toBeNull();
    expect(r.truncated).toBe(true);
  });

  it("maxCost 恰好够：单镜关限 1 步 → 有解 par = 1", () => {
    const level = base({ targets: [{ cell: cell(2, 0), color: "red" }] });
    const r = solve(level, { maxCost: 1 });
    expect(r.solved).toBe(true);
    expect(r.par).toBe(1);
    expect(r.truncated).toBe(false);
  });

  it("maxNodes 挡住搜索：节点上限 1 → 未穷尽时标 truncated", () => {
    const level = base({ targets: [{ cell: cell(2, 2), color: "red" }] });
    const r = solve(level, { maxNodes: 1 });
    expect(r.truncated).toBe(true);
  });

  it("有解时 par 是最小的：能 1 步的关不会给 2 步", () => {
    const level = base({ targets: [{ cell: cell(2, 0), color: "red" }] });
    const r = solve(level, { maxCost: 6 });
    expect(r.par).toBe(1);
  });
});

describe("solve(): 第二把尺子（无视颜色）", () => {
  it("颜色不对但有路：strict 无解、colorblind 有解", () => {
    const level = base({
      sources: [{ cell: cell(0, 1), dir: 0, color: "green" }],
      targets: [{ cell: cell(4, 1), color: "red" }],
      // 棱镜预算清零：否则绿光摆棱镜能掰成红光直行（trace §4 的"入射色丢弃"），严格模式就通了
      budget: { mirrors: 2, prisms: 0, slits: 1 },
    });
    expect(solve(level).solved).toBe(false);
    const blind = solve(level, { ignoreColor: true });
    expect(blind.solved).toBe(true);
    expect(blind.par).toBe(0);
  });

  it("colorblind 解给出的 moves 在那把尺子下也是通关的", () => {
    const level = base({
      sources: [{ cell: cell(0, 1), dir: 0, color: "green" }],
      targets: [{ cell: cell(2, 0), color: "red" }],
    });
    const blind = solve(level, { ignoreColor: true });
    expect(blind.solved).toBe(true);
    const back = replay(level, blind.moves!);
    // 严格模式必须失败，否则说明"无视颜色"这把尺子没起作用
    expect(back.solved).toBe(false);
  });
});
