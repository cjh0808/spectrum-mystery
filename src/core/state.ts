/**
 * 关卡运行时状态 —— 玩家摆了什么、走了几步、通没通。
 *
 * 为什么放在 core 而不是 game：状态变换是纯数据运算，求解器（tools/）要用它
 * 做 BFS，"游戏能算的最优解"与"玩家能做的动作"必须是同一套代码（铁律）。
 *
 * solved 是派生值，不存字段：任何改 pieces 的动作之后都必须重跑 evaluate()。
 */

import { trace, type TraceResult } from "./trace.ts";
import type { Level, PlacedPiece } from "./types.ts";

export interface LevelState {
  readonly levelId: string;
  readonly pieces: readonly PlacedPiece[];
  /** 已花步数：摆 1 / 转 1 / 回收 0 */
  readonly steps: number;
  /** 最近一次判定的结果；未评估过为 null（禁止用 pieces 反推 solved） */
  readonly lastTrace: TraceResult | null;
}

/** 开一关：预置物算进场上，但不算玩家的 pieces、不计步 */
export function createState(level: Level): LevelState {
  return { levelId: level.id, pieces: [], steps: 0, lastTrace: null };
}

/** 重跑判定，把结果挂回状态（唯一允许写 lastTrace 的地方） */
export function evaluate(level: Level, state: LevelState): LevelState {
  return { ...state, lastTrace: trace(level, state.pieces) };
}

/** 整关重置（唯一的"撤销"手段） */
export function reset(level: Level): LevelState {
  return createState(level);
}

/** 是否通关：读派生结果，不自己算；"无视颜色"尺子的结果永远不算通关 */
export function isSolved(state: LevelState): boolean {
  const t = state.lastTrace;
  return t !== null && t.assumed === "strict" && t.solved;
}
