/**
 * 单指操作 —— 只认"点"这一种手势，把像素点翻成格子交给上层。
 *
 * 边界：
 *   - 像素 → 格子的映射由渲染层提供（hooks.toCell），本文件不猜坐标系
 *   - "点这一格算摆放还是旋转、双击算不算回收"由 src/game/play.ts 决定，本文件只管取点
 *   - 手指移动超过容差（拖动）或按住太久（长按）都不算点击，免得误触
 */

import type { Cell } from "../core/index.ts";

/** 超出手指抖动仍算"点"的容差（CSS 像素） */
const MOVE_TOLERANCE_PX = 12;
/** 按住超过这么久的抬手不算"点"（避免把长按当成点击） */
const PRESS_TIMEOUT_MS = 900;

export interface InputHooks {
  /** 像素坐标 → 格子；落在棋盘外返回 null */
  readonly toCell: (point: { x: number; y: number }) => Cell | null;
  /** 点中格子后的回调（摆放 / 旋转 / 回收由上层按 legalMoves 决定） */
  readonly onTap: (cell: Cell) => void;
  /** 注入时钟，测试里可以喂假时间；默认 performance.now() */
  readonly now?: () => number;
}

/** 返回卸载函数，便于切关/热更新时摘掉监听 */
export function attachInput(canvas: HTMLCanvasElement, hooks: InputHooks): () => void {
  const now = hooks.now ?? ((): number => globalThis.performance.now());
  let down: { readonly id: number; readonly x: number; readonly y: number; readonly at: number } | null =
    null;

  const onPointerDown = (event: PointerEvent): void => {
    down = { id: event.pointerId, x: event.clientX, y: event.clientY, at: now() };
    // 抓住指针：按在画布内、在画布外松手时也能收到 pointerup，
    // 否则 down 会残留到下一次按下，可能错配成一次幻影点击
    if (typeof canvas.setPointerCapture === "function") {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // 指针已失效等情况下浏览器会抛，忽略即可（不影响正常点击）
      }
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    const start = down;
    down = null;
    if (start === null || start.id !== event.pointerId) return;

    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > MOVE_TOLERANCE_PX || now() - start.at > PRESS_TIMEOUT_MS) return;

    const rect = canvas.getBoundingClientRect();
    const cell = hooks.toCell({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    if (cell !== null) hooks.onTap(cell);
  };

  const onPointerCancel = (): void => {
    down = null;
  };

  const onLostCapture = (): void => {
    down = null;
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("lostpointercapture", onLostCapture);

  return () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
    canvas.removeEventListener("lostpointercapture", onLostCapture);
  };
}
