/**
 * 渲染层 —— 只管画，不管判定。
 *
 * 现在画的是"占位场景"：网格 + 墙 + 光源 + 一条直的占位光 + 目标。
 * 它证明 canvas / 设备像素比 / 配色 / 网格坐标这条链路是通的，
 * 但它画的不是 trace() 的结果（判定还没写）。
 */

import type { Level } from "../core/types.ts";

export interface Viewport {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  resize: () => void;
  readonly tile: () => number;
  readonly origin: () => { x: number; y: number };
}

const BG = "#0b0d12";
const GRID_LINE = "#1d2230";
const WALL = "#2b3346";
const TARGET = "#e8edf7";
const BEAM_PLACEHOLDER = "rgba(232,237,247,0.55)";
const LAMP = "#ffd479";

export function createViewport(canvas: HTMLCanvasElement): Viewport {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("拿不到 2D context");

  let tile = 32;

  const resize = (): void => {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 360;
    const cssH = canvas.clientHeight || 640;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 10×10 格是关卡设计的天花板，按它算格子边长，留 8% 边距
    tile = Math.floor((Math.min(cssW, cssH) * 0.92) / 10);
  };

  resize();

  return {
    canvas,
    ctx,
    resize,
    tile: () => tile,
    origin: () => {
      const cssW = canvas.clientWidth || 360;
      const cssH = canvas.clientHeight || 640;
      return {
        x: Math.round((cssW - tile * 10) / 2),
        y: Math.round((cssH - tile * 10) / 2),
      };
    },
  };
}

export function drawScene(v: Viewport, level: Level): void {
  const { ctx, canvas } = v;
  const t = v.tile();
  const o = v.origin();
  const cssW = canvas.clientWidth || 360;
  const cssH = canvas.clientHeight || 640;

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, cssW, cssH);

  // 网格（只为看清坐标，不做装饰）
  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    ctx.beginPath();
    ctx.moveTo(o.x + i * t + 0.5, o.y);
    ctx.lineTo(o.x + i * t + 0.5, o.y + 10 * t);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(o.x, o.y + i * t + 0.5);
    ctx.lineTo(o.x + 10 * t, o.y + i * t + 0.5);
    ctx.stroke();
  }

  const cx = (c: { x: number }): number => o.x + (c.x + 0.5) * t;
  const cy = (c: { y: number }): number => o.y + (c.y + 0.5) * t;

  // 墙
  ctx.fillStyle = WALL;
  for (const w of level.walls) {
    ctx.fillRect(o.x + w.x * t + 2, o.y + w.y * t + 2, t - 4, t - 4);
  }

  // 光源
  for (const s of level.sources) {
    ctx.beginPath();
    ctx.arc(cx(s), cy(s), t * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = LAMP;
    ctx.fill();
  }

  // 目标光斑
  for (const g of level.targets) {
    ctx.beginPath();
    ctx.arc(cx(g), cy(g), t * 0.2, 0, Math.PI * 2);
    ctx.strokeStyle = TARGET;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // 占位光：一条直的光带（不是判定结果，判定还没写）
  const src = level.sources[0];
  if (src) {
    ctx.beginPath();
    ctx.moveTo(cx(src), cy(src));
    ctx.lineTo(o.x + 10 * t, cy(src));
    ctx.strokeStyle = BEAM_PLACEHOLDER;
    ctx.lineWidth = Math.max(2, t * 0.08);
    ctx.stroke();
  }
}
