/**
 * 渲染逻辑契约测试 —— 用"假 canvas"记录绘制调用，证明 drawScene 发出的指令是对的。
 *
 * 注意边界：这**不证明画面好看**（像素级观感只能人眼看），
 * 只证明"该画的都画了、不该画的没画"（背景/网格/墙/光源/光斑/占位光）。
 */

import { describe, expect, it } from "vitest";
import { createViewport, drawScene } from "../src/render/canvas.ts";
import { PLACEHOLDER_LEVEL } from "../src/levels/manifest.ts";

type Op = { name: string; args: number[] };

function fakeCanvas(cssW = 420, cssH = 800) {
  const ops: Op[] = [];
  const ctx: Record<string, unknown> = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    setTransform: (...a: number[]) => ops.push({ name: "setTransform", args: a }),
    fillRect: (...a: number[]) => ops.push({ name: "fillRect", args: a }),
    beginPath: () => ops.push({ name: "beginPath", args: [] }),
    moveTo: (...a: number[]) => ops.push({ name: "moveTo", args: a }),
    lineTo: (...a: number[]) => ops.push({ name: "lineTo", args: a }),
    stroke: () => ops.push({ name: "stroke", args: [] }),
    arc: (...a: number[]) => ops.push({ name: "arc", args: a }),
    fill: () => ops.push({ name: "fill", args: [] }),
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

const count = (ops: Op[], name: string): number => ops.filter((o) => o.name === name).length;

describe("drawScene", () => {
  it("按关卡数据画出墙、光源、光斑、占位光", () => {
    const { canvas, ops } = fakeCanvas();
    const v = createViewport(canvas);
    drawScene(v, PLACEHOLDER_LEVEL);

    // 背景 1 块 + 墙 3 块
    expect(count(ops, "fillRect")).toBe(1 + PLACEHOLDER_LEVEL.walls.length);
    // 光源 1 个 + 光斑 1 个
    expect(count(ops, "arc")).toBe(
      PLACEHOLDER_LEVEL.sources.length + PLACEHOLDER_LEVEL.targets.length,
    );
    // 至少有一条折线（网格与占位光都用 moveTo/lineTo/stroke）
    expect(count(ops, "moveTo")).toBeGreaterThan(0);
    expect(count(ops, "stroke")).toBeGreaterThan(0);
    // 墙和背景用 fillRect；arc+fill 只给光源，光斑只描边
    expect(count(ops, "fill")).toBe(PLACEHOLDER_LEVEL.sources.length);
  });

  it("视口按设备像素比缩放，格子边长为正", () => {
    const { canvas, ops } = fakeCanvas();
    const v = createViewport(canvas);
    expect(canvas.width).toBe(420); // node 里 devicePixelRatio 缺省 = 1
    expect(v.tile()).toBeGreaterThan(0);
    expect(ops.some((o) => o.name === "setTransform")).toBe(true);
  });
});
