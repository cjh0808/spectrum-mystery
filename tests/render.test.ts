/**
 * 渲染逻辑契约测试 —— 用"假 canvas"记录绘制调用，按坐标断言 drawScene 发出的指令。
 *
 * 注意边界：这**不证明画面好看**（像素级观感只能人眼看），
 * 只证明坐标映射、视口尺寸、格子反查与"该画的都画了、不该画的没画"。
 */

import { describe, expect, it } from "vitest";
import { createViewport, drawScene } from "../src/render/canvas.ts";
import { RULESET_VERSION, type Level } from "../src/core/index.ts";

type Op = { name: string; args: number[]; strokeStyle?: string };

const BEAM_PLACEHOLDER = "rgba(232,237,247,0.55)";

function fakeCanvas(cssW = 420, cssH = 800) {
  const ops: Op[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "",
    textBaseline: "",
    setTransform: (...a: number[]) => ops.push({ name: "setTransform", args: a }),
    fillRect: (...a: number[]) => ops.push({ name: "fillRect", args: a }),
    beginPath: () => ops.push({ name: "beginPath", args: [] }),
    moveTo: (...a: number[]) => ops.push({ name: "moveTo", args: a }),
    lineTo: (...a: number[]) => ops.push({ name: "lineTo", args: a }),
    closePath: () => ops.push({ name: "closePath", args: [] }),
    stroke: () =>
      ops.push({ name: "stroke", args: [], strokeStyle: String(ctx.strokeStyle) }),
    arc: (...a: number[]) => ops.push({ name: "arc", args: a }),
    fill: () => ops.push({ name: "fill", args: [] }),
    fillText: (...a: (string | number)[]) =>
      ops.push({ name: "fillText", args: a.filter((x): x is number => typeof x === "number") }),
    save: () => ops.push({ name: "save", args: [] }),
    restore: () => ops.push({ name: "restore", args: [] }),
  };
  const canvas = {
    clientWidth: cssW,
    clientHeight: cssH,
    width: 0,
    height: 0,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, ops };
}

const LEVEL: Level = {
  id: "test-8x8",
  chapter: 0,
  title: "8×8 坐标测试",
  rulesetVersion: RULESET_VERSION,
  grid: { w: 8, h: 8 },
  walls: [{ x: 4, y: 3 }],
  sources: [{ cell: { x: 1, y: 4 }, dir: 0, color: "red" }],
  targets: [{ cell: { x: 7, y: 4 }, color: "yellow" }],
  fixedPieces: [
    { kind: "mirror", cell: { x: 2, y: 2 }, rotation: 0 },
    { kind: "prism", cell: { x: 3, y: 2 } },
    { kind: "slit", cell: { x: 5, y: 2 }, passColor: "green" },
  ],
  budget: { mirrors: 2, prisms: 1, slits: 1 },
  par: 0,
  solution: [],
};

const near = (a: number, b: number): boolean => Math.round(a) === Math.round(b);
const isRect = (op: Op, x: number, y: number, w: number, h: number): boolean =>
  op.name === "fillRect" &&
  op.args.length === 4 &&
  [x, y, w, h].every((v, i) => near(op.args[i], v));

describe("drawScene", () => {
  it("按 level.grid 推导坐标，墙 (4,3) 落在精确像素上", () => {
    const { canvas, ops } = fakeCanvas();
    const v = createViewport(canvas, LEVEL);
    drawScene(v, LEVEL);

    const t = v.tile();
    const o = v.origin();
    expect(t).toBe(Math.floor((Math.min(420, 800) * 0.9) / 8));
    expect(near(o.x, (420 - t * 8) / 2)).toBe(true);
    expect(near(o.y, (800 - t * 8) / 2)).toBe(true);

    // 背景 + 唯一的墙
    expect(ops.filter((op) => op.name === "fillRect")).toHaveLength(2);
    expect(ops.some((op) => isRect(op, 0, 0, 420, 800))).toBe(true);
    expect(
      ops.some((op) =>
        isRect(op, o.x + 4 * t + 2, o.y + 3 * t + 2, t - 4, t - 4),
      ),
    ).toBe(true);

    // 网格与占位光都不得越过 8×8 边界（不再写死 10）
    expect(ops.some((op) => op.name === "lineTo" && near(op.args[0], o.x + 10 * t))).toBe(
      false,
    );
    expect(ops.some((op) => op.name === "lineTo" && near(op.args[1], o.y + 10 * t))).toBe(
      false,
    );
    expect(ops.some((op) => op.name === "lineTo" && near(op.args[0], o.x + 8 * t))).toBe(
      true,
    );
    expect(ops.some((op) => op.name === "lineTo" && near(op.args[1], o.y + 8 * t))).toBe(
      true,
    );
  });

  it("toCell 与格心坐标互逆，棋盘外返回 null", () => {
    const { canvas } = fakeCanvas();
    const v = createViewport(canvas, LEVEL);
    const t = v.tile();
    const o = v.origin();

    for (let y = 0; y < LEVEL.grid.h; y++) {
      for (let x = 0; x < LEVEL.grid.w; x++) {
        expect(v.toCell({ x: o.x + (x + 0.5) * t, y: o.y + (y + 0.5) * t })).toEqual({
          x,
          y,
        });
      }
    }

    expect(v.toCell({ x: o.x - 1, y: o.y + t / 2 })).toBeNull();
    expect(v.toCell({ x: o.x + LEVEL.grid.w * t + 1, y: o.y + t / 2 })).toBeNull();
    expect(v.toCell({ x: o.x + t / 2, y: o.y - 1 })).toBeNull();
    expect(v.toCell({ x: o.x + t / 2, y: o.y + LEVEL.grid.h * t + 1 })).toBeNull();
  });

  it("固定物件三态区分：镜面斜线、棱镜三角形、狭缝双竖线", () => {
    const { canvas, ops } = fakeCanvas();
    const v = createViewport(canvas, LEVEL);
    drawScene(v, LEVEL);

    const t = v.tile();
    const o = v.origin();
    // 棱镜用 closePath 闭合三角形
    expect(ops.some((op) => op.name === "closePath")).toBe(true);
    // 镜面 "/" 从左下到右上，狭缝在 x=5 格内有两条竖线
    expect(
      ops.some(
        (op) =>
          op.name === "moveTo" &&
          near(op.args[0], o.x + 2 * t + t * 0.2) &&
          near(op.args[1], o.y + 2 * t + t * 0.8),
      ),
    ).toBe(true);
    const slitX = [o.x + 5 * t + t * 0.35, o.x + 5 * t + t * 0.65];
    for (const sx of slitX) {
      expect(
        ops.some(
          (op) =>
            op.name === "moveTo" &&
            near(op.args[0], sx) &&
            near(op.args[1], o.y + 2 * t + t * 0.2),
        ),
      ).toBe(true);
    }
  });

  it("dprOverride 1 / 2 / 3（clamp 到 2）分别缩放 canvas", () => {
    for (const [override, expected] of [
      [1, 1],
      [2, 2],
      [3, 2],
    ] as const) {
      const { canvas, ops } = fakeCanvas();
      const v = createViewport(canvas, LEVEL, override);
      expect(canvas.width).toBe(420 * expected);
      expect(canvas.height).toBe(800 * expected);
      expect(ops.find((op) => op.name === "setTransform")?.args).toEqual([
        expected,
        0,
        0,
        expected,
        0,
        0,
      ]);
      expect(v.tile()).toBeGreaterThan(0);
    }

    const { canvas } = fakeCanvas();
    createViewport(canvas, LEVEL);
    expect(canvas.width).toBe(420); // node 里 devicePixelRatio 缺省 = 1
  });

  it("canvas 尺寸为 0 时抛错，不静默兜底", () => {
    expect(() => createViewport(fakeCanvas(0, 800).canvas, LEVEL)).toThrow();
    expect(() => createViewport(fakeCanvas(420, 0).canvas, LEVEL)).toThrow();
  });

  it("默认不画占位光，showPlaceholderBeam=true 时才画", () => {
    const { canvas, ops } = fakeCanvas();
    const v = createViewport(canvas, LEVEL);
    drawScene(v, LEVEL);
    expect(ops.some((op) => op.name === "stroke" && op.strokeStyle === BEAM_PLACEHOLDER)).toBe(
      false,
    );

    const { canvas: canvas2, ops: ops2 } = fakeCanvas();
    const v2 = createViewport(canvas2, LEVEL);
    drawScene(v2, LEVEL, { showPlaceholderBeam: true });
    const t = v2.tile();
    const o = v2.origin();
    expect(
      ops2.some((op) => op.name === "stroke" && op.strokeStyle === BEAM_PLACEHOLDER),
    ).toBe(true);
    expect(
      ops2.some(
        (op) =>
          op.name === "lineTo" &&
          near(op.args[0], o.x + LEVEL.grid.w * t) &&
          near(op.args[1], o.y + (4 + 0.5) * t),
      ),
    ).toBe(true);
  });

  it("传了 beams 就按颜色画折线：首格 moveTo、拐角格心成顶点、末段接到终止格", () => {
    const { canvas, ops } = fakeCanvas();
    const v = createViewport(canvas, LEVEL);
    const t = v.tile();
    const o = v.origin();
    drawScene(v, LEVEL, {
      beams: [
        {
          color: "red",
          // 段口径：每段含起点格、不含终点格 —— 拐角格 (4,4) 是第二段的起点
          segments: [
            { dir: 0, cells: [{ x: 1, y: 4 }, { x: 2, y: 4 }, { x: 3, y: 4 }] },
            { dir: 1, cells: [{ x: 4, y: 4 }, { x: 4, y: 5 }] },
          ],
          endReason: "target",
        },
        { color: "blue", segments: [], endReason: "beam-cap" },
      ],
    });
    const center = (x: number, y: number): [number, number] => [
      o.x + (x + 0.5) * t,
      o.y + (y + 0.5) * t,
    ];
    const [sx, sy] = center(1, 4);
    expect(
      ops.some((op) => op.name === "moveTo" && near(op.args[0], sx) && near(op.args[1], sy)),
    ).toBe(true);
    expect(
      ops.some((op) => op.name === "stroke" && op.strokeStyle === "#ff4d4d"),
    ).toBe(true);
    // 拐角：镜面格 (4,4) 的格心必须是折线顶点（否则 90° 反射会被画成斜弦）
    const [cx4, cy4] = center(4, 4);
    expect(
      ops.some((op) => op.name === "lineTo" && near(op.args[0], cx4) && near(op.args[1], cy4)),
    ).toBe(true);
    // 终止格：末段沿 dir 再补一格到靶 (4,6)
    const [tx, ty] = center(4, 6);
    expect(
      ops.some((op) => op.name === "lineTo" && near(op.args[0], tx) && near(op.args[1], ty)),
    ).toBe(true);
    // 空 segments 的束不该产生任何笔触
    expect(ops.some((op) => op.name === "stroke" && op.strokeStyle === "#4da6ff")).toBe(false);
  });
});
