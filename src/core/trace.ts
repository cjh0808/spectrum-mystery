/**
 * 光线追踪 —— 本作的判定核心，全项目只有这一份。
 *
 * 职责：给一个 Level + 玩家摆好的镜片/棱镜/狭缝，算出所有光束路径、
 *       每个光斑最终是什么颜色、这一关通没通。
 *
 * 约束：
 *   - 纯函数，不碰 DOM、不读全局状态（生成器要在 Node 里跑它几千次）
 *   - 光路按整格推进，反射落在格边界（与表现层解耦）
 *   - 反射上限 MAX_BOUNCES，超限的光束按"作废"处理，不许抛异常
 */

import type { Cell, Color, Dir, Level } from "./types.ts";

/** 一束光的完整路径（按经过的格子记录，渲染直接拿来画） */
export interface Beam {
  readonly color: Color;
  readonly cells: readonly Cell[];
  readonly dir: Dir;
}

/** 判定结果 */
export interface TraceResult {
  readonly beams: readonly Beam[];
  /** 每个目标光斑实际收到的颜色（没收到光就不在里面） */
  readonly litTargets: readonly { readonly target: Cell; readonly color: Color }[];
  readonly solved: boolean;
}

/** 玩家摆放物（与 Level 里的预置物分开：预置物转不动，玩家的能转） */
export interface PlacedPiece {
  readonly kind: "mirror" | "prism" | "slit";
  readonly cell: Cell;
  /** mirror: 朝向索引；prism / slit: 旋转次数 0~3 */
  readonly rotation: number;
}

/** TODO(评审后实现)：骨架阶段只留签名，故意不写实现 */
export function trace(_level: Level, _pieces: readonly PlacedPiece[]): TraceResult {
  throw new Error("TODO: trace 未实现（骨架阶段故意留空）");
}
