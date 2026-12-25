import { createViewport, drawScene } from "./render/canvas.ts";
import { PLACEHOLDER_LEVEL } from "./levels/manifest.ts";

/**
 * 启动顺序（骨架阶段）：
 *   1. 拿到 canvas，按设备像素比建视口
 *   2. 画一个"占位场景"，验证 canvas / 网格 / 配色链路是通的
 *
 * 判定（光线追踪）还没写：这里画的是一条直的占位光，不是 trace() 的结果。
 */
const canvas = document.querySelector<HTMLCanvasElement>("#stage");
if (!canvas) throw new Error("#stage 画布不存在，index.html 被改坏了");

const viewport = createViewport(canvas);
drawScene(viewport, PLACEHOLDER_LEVEL);

// 旋转手机 / 拖动窗口时重算视口
globalThis.addEventListener("resize", () => {
  viewport.resize();
  drawScene(viewport, PLACEHOLDER_LEVEL);
});
