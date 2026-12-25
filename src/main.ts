import { createViewport, drawScene } from "./render/canvas.ts";
import { RULESET_VERSION, createState, type Level } from "./core/index.ts";
import { PLACEHOLDER_LEVEL } from "./levels/manifest.ts";

declare global {
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
  interface ImportMetaEnv {
    readonly DEV: boolean;
  }
}

/**
 * 启动顺序（骨架阶段）：
 *   1. 拿到 canvas，按设备像素比建视口
 *   2. 开发态画占位场景验证链路；生产态画空棋盘提示"关卡数据待生成"
 *
 * 判定（光线追踪）还没写：这里画的是一条直的占位光，不是 trace() 的结果。
 */
const canvas = document.querySelector<HTMLCanvasElement>("#stage");
if (!canvas) throw new Error("#stage 画布不存在，index.html 被改坏了");

// 生产构建里 import.meta.env.DEV 会被替换为 false，占位关随之被摇掉
const level: Level | null = import.meta.env.DEV ? PLACEHOLDER_LEVEL : null;
const EMPTY_LEVEL: Level = {
  id: "empty",
  chapter: 0,
  title: "关卡数据待生成",
  rulesetVersion: RULESET_VERSION,
  grid: { w: 5, h: 5 },
  walls: [],
  sources: [],
  targets: [],
  fixedPieces: [],
  budget: { mirrors: 0, prisms: 0, slits: 0 },
  par: 0,
  solution: [],
};

const activeLevel = level ?? EMPTY_LEVEL;
const viewport = createViewport(canvas, activeLevel);
// 骨架阶段还没有输入接线，玩家物件恒为空；签名先对上，填肉时只换数据不换画法
const state = createState(activeLevel);

const draw = (): void => {
  drawScene(viewport, activeLevel, { pieces: state.pieces });
  if (!level) {
    const { ctx } = viewport;
    const o = viewport.origin();
    const t = viewport.tile();
    ctx.fillStyle = "#e8edf7";
    ctx.font = `${Math.max(12, Math.round(t * 0.32))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("关卡数据待生成", o.x + (activeLevel.grid.w * t) / 2, o.y + (activeLevel.grid.h * t) / 2);
  }
};

draw();

// 旋转手机 / 拖动窗口时重算视口
globalThis.addEventListener("resize", () => {
  viewport.resize();
  draw();
});
