/**
 * 点击语义契约测试 —— 锁住"点一下到底算什么"。
 *
 * 重点不是覆盖率，而是这三条铁律：
 *   1) 摆/转 各 1 步，回收 0 步且不涨价（双击要退回上一击的步价）
 *   2) 非法点击（墙/光源/目标/超配额/转棱镜）不改状态、只给提示
 *   3) **玩家用点击能把 50 关全部打通，且步数正好等于求解器给的 par**（UI 层与判定层同一套规则）
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { RULESET_VERSION, type Level } from "../src/core/index.ts";
import { KIND_NAME, PLAY_KINDS, select, start, tap, view, type Play } from "../src/game/play.ts";
import { CHAPTERS } from "../src/levels/manifest.ts";

const LEVEL: Level = {
  id: "t-1",
  chapter: 0,
  title: "点击测试关",
  rulesetVersion: RULESET_VERSION,
  grid: { w: 5, h: 5 },
  walls: [{ x: 0, y: 0 }],
  sources: [{ cell: { x: 2, y: 0 }, dir: 1, color: "red" }],
  targets: [{ cell: { x: 4, y: 4 }, color: "red" }],
  fixedPieces: [{ kind: "mirror", cell: { x: 1, y: 1 }, rotation: 0 }],
  budget: { mirrors: 2, prisms: 1, slits: 1 },
  par: 0,
  solution: [],
};

/** 摆一件镜面到 (2,2)：返回摆完的状态 */
function placed(): Play {
  return tap(start(LEVEL), { x: 2, y: 2 }, 0);
}

describe("点空格 = 摆当前件", () => {
  it("摆的是工具条选中的件，默认镜面 \"/\"，计 1 步", () => {
    const play = placed();
    expect(play.state.pieces).toEqual([{ kind: "mirror", cell: { x: 2, y: 2 }, rotation: 0 }]);
    expect(play.state.steps).toBe(1);
    expect(compute(view(play))).toMatchObject({ steps: 1, remaining: { mirror: 1, prism: 1, slit: 1 } });
  });

  it("换件后摆出来的是另一种件", () => {
    const play = tap(select(start(LEVEL), "slit"), { x: 3, y: 3 }, 0);
    expect(play.state.pieces).toEqual([{ kind: "slit", cell: { x: 3, y: 3 }, passColor: "red" }]);
  });

  it("三种件的名字都在（HUD 提示要用）", () => {
    expect(KIND_NAME).toEqual({ mirror: "镜面", prism: "棱镜", slit: "狭缝" });
  });
});

describe("点已有件 = 转一下", () => {
  it("镜面顺时针 45°，再点继续转，计步各 1", () => {
    let play = placed();
    play = tap(play, { x: 2, y: 2 }, 1000);
    expect(play.state.pieces[0]).toMatchObject({ rotation: 1 });
    play = tap(play, { x: 2, y: 2 }, 2000);
    expect(play.state.pieces[0]).toMatchObject({ rotation: 2 });
    expect(play.state.steps).toBe(3);
  });

  it("狭缝换色：点一下 red → green，语义是换色不是旋转", () => {
    let play = tap(select(start(LEVEL), "slit"), { x: 3, y: 3 }, 0);
    play = tap(play, { x: 3, y: 3 }, 1000);
    expect(play.state.pieces[0]).toMatchObject({ kind: "slit", passColor: "green" });
  });

  it("棱镜不可转：点一下就是回收；收掉刚摆的那片，连那 1 步一起退", () => {
    let play = tap(select(start(LEVEL), "prism"), { x: 3, y: 3 }, 0);
    expect(play.state.steps).toBe(1);
    play = tap(play, { x: 3, y: 3 }, 1000); // 单击即回收，不靠双击窗口
    expect(play.state.pieces).toEqual([]);
    expect(play.state.steps).toBe(0); // 撤销最近一击：净步 0（与镜面双击回收同口径）
    expect(play.notice).toContain("已回收棱镜");
    play = tap(play, { x: 3, y: 2 }, 2000);
    expect(play.state.steps).toBe(1);
  });

  // 回归：曾经棱镜只有"刚摆上 300ms 内再点"才能回收，点过别的格子后就永久锁死（38 关棱镜预算只有 1 片）
  it("棱镜摆错、点过别的格子、隔一秒再点，仍然收得回来", () => {
    let play = tap(select(start(LEVEL), "prism"), { x: 3, y: 3 }, 0);
    play = tap(play, { x: 5, y: 5 }, 500); // 配额已满 → 只给提示，双击窗口被清
    expect(play.lastTap).toBeNull();
    const steps = play.state.steps;
    play = tap(play, { x: 3, y: 3 }, 1500);
    expect(play.state.pieces.filter((p) => p.kind === "prism")).toHaveLength(0);
    expect(play.state.steps).toBe(steps);
  });
});

describe("双击 = 回收（0 步，且纠错不涨价）", () => {
  it("摆完立刻双击：件没了，步数回到 0", () => {
    const play = tap(placed(), { x: 2, y: 2 }, 100);
    expect(play.state.pieces).toEqual([]);
    expect(play.state.steps).toBe(0);
    expect(play.notice).toBe("已回收镜面");
  });

  it("转完再双击：件没了，只剩当初那 1 步摆放（不是 2 步）", () => {
    let play = tap(placed(), { x: 2, y: 2 }, 1000); // 转一下 = 第 2 步
    expect(play.state.steps).toBe(2);
    play = tap(play, { x: 2, y: 2 }, 1100); // 窗内第二击
    expect(play.state.pieces).toEqual([]);
    expect(play.state.steps).toBe(1);
  });

  it("两击隔太久不算双击，仍是普通的第二次旋转", () => {
    const play = tap(placed(), { x: 2, y: 2 }, 10_000);
    expect(play.state.pieces).toHaveLength(1);
    expect(play.state.steps).toBe(2);
  });

  it("换工具条会清掉双击窗口（避免换件被当成回收）", () => {
    const play = tap(select(placed(), "prism"), { x: 2, y: 2 }, 100);
    expect(play.state.pieces).toHaveLength(1);
    expect(play.state.steps).toBe(2); // 转了一下，不是回收
  });
});

describe("非法点击不改状态", () => {
  it("墙 / 光源 / 目标 / 预置物 都不能摆，只给原因", () => {
    const base = start(LEVEL);
    for (const [cell, reason] of [
      [{ x: 0, y: 0 }, "墙"],
      [{ x: 2, y: 0 }, "光源"],
      [{ x: 4, y: 4 }, "目标"],
      [{ x: 1, y: 1 }, "预置物"],
    ] as const) {
      const play = tap(base, cell, 0);
      expect(play.state.steps).toBe(0);
      expect(play.state.pieces).toEqual([]);
      expect(play.notice).toContain(reason);
    }
  });

  it("配额用尽后不能再摆，提示点名是哪一种件", () => {
    let play = tap(select(start(LEVEL), "slit"), { x: 3, y: 3 }, 0);
    play = tap(play, { x: 3, y: 4 }, 1000); // 狭缝配额只有 1
    expect(play.state.pieces).toHaveLength(1);
    expect(play.state.steps).toBe(1);
    expect(play.notice).toBe("狭缝配额已用完");
  });
});

/** 把 PlayView 摊平，方便 toMatchObject 断言嵌套字段 */
function compute(v: ReturnType<typeof view>): Record<string, unknown> {
  return { steps: v.steps, par: v.par, solved: v.solved, remaining: v.remaining };
}

describe("用点击重放求解器的解：50 关全部可通关且步数 = par", () => {
  const clock = 1_000_000;

  it("每关的 solution 都能被点击动作一比一复现", () => {
    const problems: string[] = [];
    for (const level of CHAPTERS.flat()) {
      let play = start(level);
      let t = clock;
      for (const move of level.solution) {
        t += 1000; // 每击都跨过双击窗口
        if (move.kind === "place") {
          play = tap(select(play, move.piece.kind), move.piece.cell, t);
        } else if (move.kind === "rotate") {
          play = tap(play, move.cell, t);
        } else {
          play = tap(play, move.cell, t);
          play = tap(play, move.cell, t + 50); // 双击回收
        }
      }
      const v = view(play);
      if (!v.solved) problems.push(`${level.id} 没能通关（${play.state.steps} 步 / par ${level.par}）`);
      else if (v.steps !== level.par) problems.push(`${level.id} 步数 ${v.steps} ≠ par ${level.par}`);
      else if (!v.optimal) problems.push(`${level.id} 判为最优却 optimal=false`);
    }
    expect(problems).toEqual([]);
  });

  it("没有一关的最优解需要回收（回收 0 步但白花一次点击，说明生成器解不干净）", () => {
    const withRemove = CHAPTERS.flat()
      .filter((level) => level.solution.some((move) => move.kind === "remove"))
      .map((level) => level.id);
    expect(withRemove).toEqual([]);
  });
});

// 工具条是玩家看得见的"可摆件名单"，PLAY_KINDS 是玩法层认的同一份名单。
// 两边任何一侧加/减一件都要同步，否则玩家会看到一个点不出来的按钮（狭缝下线时踩过）。
describe("工具条与 PLAY_KINDS 同步", () => {
  it("index.html 的 data-kind 按钮与 PLAY_KINDS 一一对应", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const inHtml = [...html.matchAll(/data-kind="([^"]+)"/g)].map((m) => m[1]);
    expect(inHtml).toEqual([...PLAY_KINDS]);
    // 名单里的每一件都得有名字，否则提示文案会变成 undefined
    for (const kind of PLAY_KINDS) expect(KIND_NAME[kind]).toBeTruthy();
  });
});
