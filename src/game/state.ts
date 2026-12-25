/**
 * 关卡运行时状态 —— 玩家摆了什么、走了几步、通没通。
 *
 * 约束：只做"数据 + 纯函数变换"，不碰 canvas、不碰 DOM 事件。
 * 这样引擎无关，将来换渲染方式（WebGL / 原生壳）不用重写规则。
 */

import type { PlacedPiece } from "../core/trace.ts";

export interface LevelState {
  readonly levelId: string;
  readonly pieces: readonly PlacedPiece[];
  /** 已花步数：摆 1 次 = 1，转 1 次 = 1 */
  readonly steps: number;
  readonly solved: boolean;
}

/** TODO(评审后实现)：新建状态 / 摆放 / 旋转（顺时针 90°）/ 回收 / 整关重置 */
export function createState(_levelId: string): LevelState {
  throw new Error("TODO: createState 未实现（骨架阶段故意留空）");
}
