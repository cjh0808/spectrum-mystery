import { createViewport, drawScene } from "./render/canvas.ts";
import { createState, trace, type Level } from "./core/index.ts";
import { CHAPTERS } from "./levels/manifest.ts";

/**
 * 启动顺序：
 *   1. 拿第一章第一关（`npm run produce` 产出）；拿不到就回退占位关
 *   2. 建视口 + 状态，跑一次 `trace()` 拿到光束
 *   3. 画场景 + 光束；resize 时重算
 *
 * 交互（点镜片转 45°）还没接：`attachInput` 在 2027-01-13 开工阶段接上。
 */
const canvas = document.querySelector<HTMLCanvasElement>("#stage");
if (!canvas) throw new Error("#stage 画布不存在，index.html 被改坏了");

const level: Level | undefined = CHAPTERS[0]?.[0];
if (!level) throw new Error("50 关还没产出：先跑 `npm run produce`");

const viewport = createViewport(canvas, level);
const state = createState(level);

const draw = (): void => {
  drawScene(viewport, level, { pieces: state.pieces, beams: trace(level, state.pieces).beams });
};

draw();

// 旋转手机 / 拖动窗口时重算视口
globalThis.addEventListener("resize", () => {
  viewport.resize();
  draw();
});
