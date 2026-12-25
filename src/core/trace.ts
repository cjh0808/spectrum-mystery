/**
 * 光线追踪 —— 判定的唯一实现。**游戏与求解器都只调它。**
 *
 * 契约（改动必须升级 RULESET_VERSION 并同步 docs/03_判定契约.md）：
 *   1. 物件恒在格心，光沿格心→格心整数直线走；方向 4 个。
 *   2. 单束光最多反射 MAX_BOUNCES 次，超限该束作废（不抛异常）。
 *   3. 两束光交叉互不影响。
 *   4. 光斑吸光：到达即停止该束，不继续传播；打墙同样吸收作废（endReason = "wall"）。
 *   5. 光束数上限 MAX_BEAMS、步进上限 TRACE_STEPS，超限按"作废"处理。
 *   6. solved = 每个 targets 都被命中且颜色精确匹配（beams 之和再按叠色表合成）。
 *   7. opts.ignoreColor = 难度方法论里的"无视颜色"那把尺子：叠色恒真、棱镜不分叉。
 *   8. 第二参数只放**玩家**物件；level.fixedPieces 由 trace 自己合并（调用方不许先合并）。
 *
 * 现状：类型与契约已定稿，实现留空（骨架修订 v1 的边界）。
 */

import type { Cell, Color, Dir, Level, PlacedPiece } from "./types.ts";

/** 一段直线：从某格沿 dir 走到下一事件点（含起点格，不含终点格） */
export interface Segment {
  readonly dir: Dir;
  readonly cells: readonly Cell[];
}

export type BeamEndReason =
  | "target" // 落靶被吸收
  | "wall" // 打墙被吸收
  | "out" // 出界
  | "loop" // 回到走过的位置（环）
  | "source" // 被打回光源，作废
  | "budget" // 反射次数 / 步进预算耗尽
  | "beam-cap"; // 光束数超上限

export interface Beam {
  readonly color: Color;
  readonly segments: readonly Segment[];
  readonly endReason: BeamEndReason;
}

export interface TargetHit {
  readonly targetIndex: number;
  readonly required: Color;
  /** 落到该光斑的光束数 */
  readonly beams: number;
  /** 落到该光斑的每束光的颜色（原始，不合成）——结算文案与"无视颜色"尺子都靠它 */
  readonly landed: readonly Color[];
  /** 按叠色表合成后的颜色；没有光落靶或叠色非法时为 null */
  readonly actual: Color | null;
  /**
   * 判定顺序（写 trace 的人必须按这个顺序赋值）：
   * landed 为空 → none；合成 null → invalid-mix；actual !== required → color-mismatch；否则 matched。
   * ignoreColor 的 trace 里 matched 只表示"够得着"，它的 TraceResult **不得**进 isSolved（isSolved 要求 assumed==="strict"）。
   */
  readonly reason: "matched" | "none" | "invalid-mix" | "color-mismatch";
  readonly matched: boolean;
}

export interface TraceOptions {
  /** 默认 RULESET_VERSION 对应的 MAX_BOUNCES */
  readonly maxBounces?: number;
  /** "无视颜色"尺子：叠色恒真、棱镜只走直行 */
  readonly ignoreColor?: boolean;
}

export interface TraceResult {
  readonly beams: readonly Beam[];
  /** 与 level.targets 一一对应，未命中的也列出来（省得调用方反查） */
  readonly hits: readonly TargetHit[];
  readonly solved: boolean;
  /** 本次判定用的是哪把尺子，防止上层误用 colorblind 结果当通关 */
  readonly assumed: "strict" | "colorblind";
}

export function trace(
  _level: Level,
  _pieces: readonly PlacedPiece[],
  _opts?: TraceOptions,
): TraceResult {
  throw new Error("TODO: trace 未实现 —— 契约见 docs/03_判定契约.md，实现前先读它");
}
