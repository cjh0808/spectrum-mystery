/**
 * 渲染层 —— 只管画，不管判定。
 *
 * 现在画的是"占位场景"：网格 + 墙 + 光源 + 一条直的占位光 + 目标 + 预置物。
 * 它证明 canvas / 设备像素比 / 配色 / 网格坐标这条链路是通的，
 * 但它画的不是 trace() 的结果（判定还没写）。
 */

import {
  DIR_VECTOR,
  MAX_GRID,
  orientOf,
  type Beam,
  type BeamEndReason,
  type Cell,
  type Color,
  type Level,
  type PlacedPiece,
} from "../core/index.ts";

export interface Viewport {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  resize: () => void;
  readonly tile: () => number;
  readonly origin: () => { x: number; y: number };
  /** 像素坐标 → 格子；落在棋盘外返回 null（供 InputHooks.toCell 用） */
  readonly toCell: (point: { x: number; y: number }) => Cell | null;
}

const BG = "#0b0d12";
const GRID_LINE = "#1d2230";
const WALL = "#2b3346";
const TARGET = "#e8edf7";
const BEAM_PLACEHOLDER = "rgba(232,237,247,0.55)";
const LAMP = "#ffd479";
/** 玩家摆上去的物件：与预置物同形不同色，一眼能分清"这是你放的" */
const PLAYER = "#7aa2ff";

/** 这些终止原因意味着"光停在某一格"，末段要沿穿行方向补一格把折线接到那格格心 */
const ENDS_AT_CELL: ReadonlySet<BeamEndReason> = new Set<BeamEndReason>([
  "target",
  "wall",
  "slit",
  "prism",
]);

export function createViewport(
  canvas: HTMLCanvasElement,
  level: Level,
  dprOverride?: number,
): Viewport {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("拿不到 2D context");

  const { w, h } = level.grid;
  if (w <= 0 || h <= 0 || w > MAX_GRID || h > MAX_GRID) {
    throw new Error(`非法的棋盘尺寸: ${w}×${h}（上限 ${MAX_GRID}）`);
  }

  let tile = 0;
  let ox = 0;
  let oy = 0;

  const resize = (): void => {
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (!cssW || !cssH) throw new Error("画布尺寸为 0，无法建立视口");

    const dpr = Math.min(dprOverride ?? (globalThis.devicePixelRatio || 1), 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 棋盘尺寸完全由 level.grid 推导，留 10% 边距
    tile = Math.floor((Math.min(cssW, cssH) * 0.9) / Math.max(w, h));
    if (tile <= 0) throw new Error("画布过小，无法容纳棋盘");
    ox = (cssW - tile * w) / 2;
    oy = (cssH - tile * h) / 2;
  };

  resize();

  const toCell = (point: { x: number; y: number }): Cell | null => {
    const x = Math.floor((point.x - ox) / tile);
    const y = Math.floor((point.y - oy) / tile);
    if (x < 0 || x >= w || y < 0 || y >= h) return null;
    return { x, y };
  };

  return {
    canvas,
    ctx,
    resize,
    tile: () => tile,
    origin: () => ({ x: ox, y: oy }),
    toCell,
  };
}

/** 物件的几何：镜子按朝向画线、棱镜像个三角形、狭缝两道竖线（固定件与玩家件共用） */
function piecePath(
  ctx: CanvasRenderingContext2D,
  piece: PlacedPiece,
  o: { x: number; y: number },
  t: number,
): void {
  const x0 = o.x + piece.cell.x * t;
  const y0 = o.y + piece.cell.y * t;
  const pad = t * 0.2;
  switch (piece.kind) {
    case "mirror": {
      const orient = orientOf(piece.rotation);
      if (orient === "/") {
        ctx.moveTo(x0 + pad, y0 + t - pad);
        ctx.lineTo(x0 + t - pad, y0 + pad);
      } else if (orient === "\\") {
        ctx.moveTo(x0 + pad, y0 + pad);
        ctx.lineTo(x0 + t - pad, y0 + t - pad);
      } else if (orient === "—") {
        ctx.moveTo(x0 + pad, y0 + t / 2);
        ctx.lineTo(x0 + t - pad, y0 + t / 2);
      } else {
        ctx.moveTo(x0 + t / 2, y0 + pad);
        ctx.lineTo(x0 + t / 2, y0 + t - pad);
      }
      break;
    }
    case "prism": {
      ctx.moveTo(x0 + t / 2, y0 + pad);
      ctx.lineTo(x0 + t - pad, y0 + t - pad);
      ctx.lineTo(x0 + pad, y0 + t - pad);
      ctx.closePath();
      break;
    }
    case "slit": {
      ctx.moveTo(x0 + t * 0.35, y0 + pad);
      ctx.lineTo(x0 + t * 0.35, y0 + t - pad);
      ctx.moveTo(x0 + t * 0.65, y0 + pad);
      ctx.lineTo(x0 + t * 0.65, y0 + t - pad);
      break;
    }
  }
}

export interface DrawOptions {
  /** 玩家摆上去的物件（fixedPieces 由 level 自带，不用传） */
  readonly pieces?: readonly PlacedPiece[];
  /** 判定结果里的光束（按颜色画折线；不传就只画场景） */
  readonly beams?: readonly Beam[];
  /** 骨架阶段的可视化开关：画一条直光带，证明链路通；不是判定结果 */
  readonly showPlaceholderBeam?: boolean;
}

/** 七色 → 笔色（美术阶段换主题时只改这张表） */
const BEAM_HEX: Readonly<Record<Color, string>> = {
  red: "#ff4d4d",
  green: "#4dff88",
  blue: "#4da6ff",
  yellow: "#ffe14d",
  cyan: "#4dfff0",
  magenta: "#ff4dd2",
  white: "#ffffff",
};

export function drawScene(v: Viewport, level: Level, opts?: DrawOptions): void {
  const { ctx, canvas } = v;
  const t = v.tile();
  const o = v.origin();
  const { w, h } = level.grid;
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, cssW, cssH);

  // 网格（只为看清坐标，不做装饰）
  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1;
  for (let i = 0; i <= w; i++) {
    ctx.beginPath();
    ctx.moveTo(o.x + i * t + 0.5, o.y);
    ctx.lineTo(o.x + i * t + 0.5, o.y + h * t);
    ctx.stroke();
  }
  for (let i = 0; i <= h; i++) {
    ctx.beginPath();
    ctx.moveTo(o.x, o.y + i * t + 0.5);
    ctx.lineTo(o.x + w * t, o.y + i * t + 0.5);
    ctx.stroke();
  }

  const cx = (c: Cell): number => o.x + (c.x + 0.5) * t;
  const cy = (c: Cell): number => o.y + (c.y + 0.5) * t;

  // 墙
  ctx.fillStyle = WALL;
  for (const wall of level.walls) {
    ctx.fillRect(o.x + wall.x * t + 2, o.y + wall.y * t + 2, t - 4, t - 4);
  }

  // 光源
  for (const s of level.sources) {
    ctx.beginPath();
    ctx.arc(cx(s.cell), cy(s.cell), t * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = LAMP;
    ctx.fill();
  }

  // 目标光斑
  for (const g of level.targets) {
    ctx.beginPath();
    ctx.arc(cx(g.cell), cy(g.cell), t * 0.2, 0, Math.PI * 2);
    ctx.strokeStyle = TARGET;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // 预置物：镜子画斜线、棱镜画三角形、狭缝画双竖线
  ctx.lineWidth = Math.max(1, t * 0.06);
  for (const piece of level.fixedPieces) {
    ctx.beginPath();
    piecePath(ctx, piece, o, t);
    ctx.strokeStyle = piece.kind === "mirror" ? WALL : piece.kind === "prism" ? LAMP : TARGET;
    ctx.stroke();
  }

  // 玩家物件：同一套几何，换一种颜色
  for (const piece of opts?.pieces ?? []) {
    ctx.beginPath();
    piecePath(ctx, piece, o, t);
    ctx.strokeStyle = PLAYER;
    ctx.stroke();
  }

  // 判定光束：一条连续折线，按颜色上笔。
  //
  // 段口径见 docs/03 §2：每段 cells **含**起点格、**不含**终点格，所以拐角格（镜面/棱镜）
  // 是下一段的起点 —— 必须把每段的每格都 lineTo，拐角才是格心顶点；只连"段首段尾"
  // 会让 90° 反射画成斜弦、两端各悬空一格。末段还要沿 dir 补一格接到终止格（靶/墙/狭缝/棱镜）。
  for (const beam of opts?.beams ?? []) {
    if (beam.segments.length === 0) continue;
    const first = beam.segments[0]?.cells[0];
    if (!first) continue;
    ctx.strokeStyle = BEAM_HEX[beam.color];
    ctx.lineWidth = Math.max(2, t * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx(first), cy(first));
    for (const seg of beam.segments) {
      for (const cell of seg.cells) ctx.lineTo(cx(cell), cy(cell));
    }
    const last = beam.segments[beam.segments.length - 1];
    const tail = last?.cells[last.cells.length - 1];
    if (tail && ENDS_AT_CELL.has(beam.endReason)) {
      const [dx, dy] = DIR_VECTOR[last.dir];
      ctx.lineTo(cx({ x: tail.x + dx, y: tail.y + dy }), cy({ x: tail.x + dx, y: tail.y + dy }));
    }
    ctx.stroke();
  }

  // 占位光：一条直的光带（不是判定结果，仅显式请求时画）
  if (opts?.showPlaceholderBeam === true) {
    const src = level.sources[0];
    if (src) {
      ctx.beginPath();
      ctx.moveTo(cx(src.cell), cy(src.cell));
      ctx.lineTo(o.x + w * t, cy(src.cell));
      ctx.strokeStyle = BEAM_PLACEHOLDER;
      ctx.lineWidth = Math.max(2, t * 0.08);
      ctx.stroke();
    }
  }
}
