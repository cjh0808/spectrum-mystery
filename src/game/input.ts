/**
 * 单指操作 —— 点一下 = 顺时针转 90°（镜面）；狭缝 = 轮换颜色；棱镜不可转。
 *
 * 约束：
 *   - 只有"点"这一种手势（不做拖拽、不做反向按钮、不做单步撤销）
 *   - 像素 → 格子的映射由渲染层提供（hooks.toCell），本文件不猜坐标系
 *   - 误点不罚：最大代价是多点两下（回收 0 步）
 */

import type { Cell } from "../core/types.ts";

export interface InputHooks {
  /** 像素坐标 → 格子；落在棋盘外返回 null */
  readonly toCell: (point: { x: number; y: number }) => Cell | null;
  /** 点中格子后的回调（摆放 / 旋转 / 回收由上层按 legalMoves 决定） */
  readonly onTap: (cell: Cell) => void;
}

/** TODO：实现后返回卸载函数，便于切关时摘掉监听 */
export function attachInput(_canvas: HTMLCanvasElement, _hooks: InputHooks): () => void {
  throw new Error("TODO: attachInput 未实现（骨架修订 v1 只定签名）");
}
