/**
 * trace() 的行为契约 —— 这些测试就是判定层的验收标准。
 * 实现者不许改这些期望值；改期望值等于改规则（必须升 RULESET_VERSION 并改 docs/03）。
 */

import { describe, expect, it } from "vitest";
import {
  createState,
  isSolved,
  RULESET_VERSION,
  trace,
  type Cell,
  type Color,
  type Dir,
  type Level,
  type PlacedPiece,
} from "../src/core/index.ts";

function level(over: Partial<Level> & Pick<Level, "sources" | "targets">): Level {
  return {
    id: "t",
    chapter: 0,
    title: "fixture",
    rulesetVersion: RULESET_VERSION,
    grid: { w: 5, h: 5 },
    walls: [],
    fixedPieces: [],
    budget: { mirrors: 4, prisms: 2, slits: 2 },
    par: 0,
    solution: [],
    ...over,
  };
}

const c = (x: number, y: number): Cell => ({ x, y });
const src = (x: number, y: number, dir: Dir, color: Color = "red") => ({ cell: c(x, y), dir, color });
const tgt = (x: number, y: number, color: Color) => ({ cell: c(x, y), color });
const mirror = (x: number, y: number, rotation: 0 | 1 | 2 | 3): PlacedPiece => ({
  kind: "mirror",
  cell: c(x, y),
  rotation,
});

describe("直线与边界", () => {
  it("光源直射同色目标：命中、吸光、段覆盖中间的格", () => {
    const L = level({ sources: [src(0, 2, 0)], targets: [tgt(4, 2, "red")] });
    const r = trace(L, []);
    expect(r.solved).toBe(true);
    expect(r.assumed).toBe("strict");
    expect(r.beams).toHaveLength(1);
    expect(r.beams[0]!.endReason).toBe("target");
    expect(r.beams[0]!.segments).toHaveLength(1);
    expect(r.beams[0]!.segments[0]!.cells).toEqual([c(1, 2), c(2, 2), c(3, 2)]);
    expect(r.hits[0]!.reason).toBe("matched");
    expect(r.hits[0]!.landed).toEqual(["red"]);
  });

  it("打墙被吸收，不命中", () => {
    const L = level({ sources: [src(0, 2, 0)], targets: [tgt(4, 2, "red")], walls: [c(2, 2)] });
    const r = trace(L, []);
    expect(r.solved).toBe(false);
    expect(r.beams[0]!.endReason).toBe("wall");
    expect(r.hits[0]!.reason).toBe("none");
    expect(r.hits[0]!.landed).toEqual([]);
  });

  it("出界作废", () => {
    const L = level({ sources: [src(0, 2, 2)], targets: [tgt(4, 2, "red")] });
    const r = trace(L, []);
    expect(r.beams[0]!.endReason).toBe("out");
    expect(r.solved).toBe(false);
  });
});

describe("镜面反射", () => {
  it("'/' 把东向光折向北，两段路径", () => {
    const L = level({
      sources: [src(0, 2, 0)],
      targets: [tgt(3, 0, "red")],
      fixedPieces: [mirror(3, 2, 0)],
    });
    const r = trace(L, []);
    expect(r.solved).toBe(true);
    expect(r.beams[0]!.segments).toHaveLength(2);
    expect(r.beams[0]!.segments[0]!.dir).toBe(0);
    expect(r.beams[0]!.segments[1]!.dir).toBe(3);
    expect(r.beams[0]!.segments[1]!.cells).toEqual([c(3, 1)]);
  });

  it("玩家物件与 fixedPieces 合并判定（第二参数只放玩家的）", () => {
    const L = level({ sources: [src(0, 2, 0)], targets: [tgt(3, 4, "red")] });
    const r = trace(L, [mirror(3, 2, 2)]); // 下标 2 = `\`，让东向光折向南
    expect(r.solved).toBe(true);
    expect(r.beams[0]!.segments[1]!.dir).toBe(1);
  });
});

describe("叠色", () => {
  it("红 + 绿 两束从不同方向落同一光斑 = 黄", () => {
    const L = level({
      sources: [src(0, 2, 0, "red"), src(4, 0, 1, "green")],
      targets: [tgt(4, 2, "yellow")],
    });
    const r = trace(L, []);
    expect(r.hits[0]!.landed).toEqual(["red", "green"]);
    expect(r.hits[0]!.actual).toBe("yellow");
    expect(r.solved).toBe(true);
  });

  it("颜色不对：红光照蓝目标 → color-mismatch，不算通关", () => {
    const L = level({ sources: [src(0, 2, 0, "red")], targets: [tgt(4, 2, "blue")] });
    const r = trace(L, []);
    expect(r.hits[0]!.actual).toBe("red");
    expect(r.hits[0]!.reason).toBe("color-mismatch");
    expect(r.solved).toBe(false);
  });

  it("白光打白目标必须成立（第 1 章要用）", () => {
    const L = level({ sources: [src(0, 2, 0, "white")], targets: [tgt(4, 2, "white")] });
    expect(trace(L, []).solved).toBe(true);
  });
});

describe("棱镜扇出（红直行 / 绿左偏 / 蓝右偏）", () => {
  it("白光进棱镜，三束各自命中三原色目标", () => {
    const L = level({
      sources: [src(0, 2, 0, "white")],
      fixedPieces: [{ kind: "prism", cell: c(2, 2) }],
      targets: [tgt(4, 2, "red"), tgt(2, 0, "green"), tgt(2, 4, "blue")],
    });
    const r = trace(L, []);
    // 3 束子光 + 1 束入射光（endReason "prism"，路径要留着给渲染）
    expect(r.beams).toHaveLength(4);
    expect(r.beams.filter((b) => b.endReason === "prism")).toHaveLength(1);
    expect(r.hits.map((h) => h.reason)).toEqual(["matched", "matched", "matched"]);
    expect(r.solved).toBe(true);
  });

  it("入射色被丢弃：黄光进棱镜也扇出三原色", () => {
    const L = level({
      sources: [src(0, 2, 0, "yellow")],
      fixedPieces: [{ kind: "prism", cell: c(2, 2) }],
      targets: [tgt(4, 2, "red"), tgt(2, 0, "green"), tgt(2, 4, "blue")],
    });
    expect(trace(L, []).solved).toBe(true);
  });
});

describe("狭缝", () => {
  it("白光被红色狭缝挡住（吸收）", () => {
    const L = level({
      sources: [src(0, 2, 0, "white")],
      fixedPieces: [{ kind: "slit", cell: c(2, 2), passColor: "red" }],
      targets: [tgt(4, 2, "white")],
    });
    const r = trace(L, []);
    expect(r.beams[0]!.endReason).toBe("slit");
    expect(r.solved).toBe(false);
  });

  it("同色光穿过狭缝继续走", () => {
    const L = level({
      sources: [src(0, 2, 0, "red")],
      fixedPieces: [{ kind: "slit", cell: c(2, 2), passColor: "red" }],
      targets: [tgt(4, 2, "red")],
    });
    const r = trace(L, []);
    expect(r.solved).toBe(true);
    expect(r.beams[0]!.segments).toHaveLength(1); // 穿过狭缝不断段
  });
});

describe("two 把尺子", () => {
  it("colorblind：颜色不对也算够得着，但 isSolved 永不认它", () => {
    const L = level({ sources: [src(0, 2, 0, "red")], targets: [tgt(4, 2, "blue")] });
    const r = trace(L, [], { ignoreColor: true });
    expect(r.assumed).toBe("colorblind");
    expect(r.hits[0]!.matched).toBe(true);
    const s = { ...createState(L), lastTrace: r };
    expect(isSolved(s)).toBe(false);
  });

  it("colorblind：棱镜不分叉（只走直行）", () => {
    const L = level({
      sources: [src(0, 2, 0, "white")],
      fixedPieces: [{ kind: "prism", cell: c(2, 2) }],
      targets: [tgt(4, 2, "white")],
    });
    expect(trace(L, [], { ignoreColor: true }).solved).toBe(true);
  });

  it("colorblind：叠色非法也照样算够得着（红+白落蓝靶）", () => {
    const L = level({
      grid: { w: 3, h: 3 },
      sources: [src(0, 1, 0, "white"), src(1, 0, 1, "red")],
      targets: [tgt(1, 1, "blue")],
    });
    const strict = trace(L, []);
    expect(strict.hits[0]!.reason).toBe("invalid-mix");
    expect(strict.solved).toBe(false);
    const blind = trace(L, [], { ignoreColor: true });
    expect(blind.hits[0]!.reason).toBe("matched");
    expect(blind.hits[0]!.matched).toBe(true);
  });

  it("光源格可穿过，不吸光", () => {
    const L = level({
      sources: [src(0, 2, 0), src(2, 2, 3)],
      targets: [tgt(4, 2, "red")],
    });
    const r = trace(L, []);
    expect(r.hits[0]!.reason).toBe("matched");
  });
});

describe("爆炸护栏", () => {
  it("四面镜子绕圈不会死循环，会以 loop/budget 收束", () => {
    const L = level({
      sources: [src(1, 2, 3)], // 从环内部往北撞进 (1,1)，随后被绕成环
      targets: [tgt(4, 4, "red")],
      fixedPieces: [mirror(1, 1, 0), mirror(3, 1, 2), mirror(3, 3, 0), mirror(1, 3, 2)],
    });
    const r = trace(L, []);
    expect(["loop", "budget"]).toContain(r.beams[r.beams.length - 1]!.endReason);
    expect(r.solved).toBe(false);
  });

  it("maxBounces 是硬上限：第 N+1 次反射不执行，以 budget 收束", () => {
    const L = level({
      grid: { w: 5, h: 5 },
      sources: [src(0, 2, 0)], // 向东
      targets: [tgt(4, 4, "red")],
      fixedPieces: [
        mirror(2, 2, 0), // "/"：东 → 北
        mirror(2, 0, 2), // "\"：北 → 西（第二次反射）
      ],
    });
    const one = trace(L, [], { maxBounces: 1 });
    // 第 2 次反射不执行：光束停在第二面镜上，以 budget 收束（撞上限那一段路仍会画出来）
    expect(one.beams[0]!.endReason, "上限 1 时第二面镜只截断不反射").toBe("budget");
    expect(one.beams[0]!.segments.length, "撞上限的那段路也要画").toBe(2);
    expect(one.solved).toBe(false);

    const two = trace(L, [], { maxBounces: 2 });
    expect(two.beams[0]!.endReason, "上限 2 时第二次反射要真的执行").not.toBe("budget");
    expect(two.beams[0]!.segments.length, "上限 2 时反射后继续走").toBeGreaterThanOrEqual(3);
  });

  it("棱镜瀑布不会超过 MAX_BEAMS", () => {
    const L = level({
      sources: [src(0, 2, 0, "white")],
      grid: { w: 10, h: 10 },
      fixedPieces: [1, 2, 3, 4].flatMap((x) => [1, 2, 3, 4].map((y) => ({ kind: "prism" as const, cell: c(x, y) }))),
      targets: [tgt(9, 2, "red")],
    });
    const r = trace(L, []);
    expect(r.beams.length).toBeLessThanOrEqual(65); // 64 条真束 + 最多 1 条 beam-cap 标记
    expect(r.beams.some((b) => b.endReason === "beam-cap")).toBe(true);
  });

  it("光源数超过 MAX_BEAMS 时也只留 1 条 beam-cap 标记", () => {
    const many = Array.from({ length: 66 }, (_, i) => src(i % 10, Math.floor(i / 10), 3));
    const L = level({ grid: { w: 10, h: 10 }, sources: many, targets: [tgt(9, 9, "red")] });
    const r = trace(L, []);
    expect(r.beams.length).toBeLessThanOrEqual(65);
    expect(r.beams.filter((b) => b.endReason === "beam-cap")).toHaveLength(1);
  });

  it("玩家物件压在预置物上直接抛错（预置物锁死，不许被覆盖）", () => {
    const L = level({
      sources: [src(0, 2, 0)],
      targets: [tgt(4, 2, "red")],
      fixedPieces: [mirror(2, 2, 0)],
    });
    expect(() => trace(L, [mirror(2, 2, 1)])).toThrow(/压在预置物上/);
  });
});
