/**
 * 规则数据表 —— 只放"已经拍板的规则"，不放流程。
 *
 * 2026-12-25 锁定的三条边界规则（实现时不许改，改了要重开讨论）：
 *   1. 单束光最多反射 24 次（防镜面自循环把求解器卡死）；被打回光源 = 该束作废，不报错。
 *   2. 两束光交叉互不影响（光不挡光）。
 *   3. 目标光斑吸光（到达即吸收、不再传播），可接多束并按叠加表合成。
 */

import type { Color } from "./types.ts";

/** 单束光的最大反射次数 */
export const MAX_BOUNCES = 24;

/**
 * 色彩叠加表：两色同斑 -> 合成色；三色同斑 -> 白。
 * 键按字母序拼，mixColors() 实现时也用同一个顺序。
 */
export const COLOR_MIX: Readonly<Record<string, Color>> = {
  "blue+green": "cyan",
  "blue+red": "magenta",
  "green+red": "yellow",
  "blue+green+red": "white",
};

/** 叠色：把一组颜色合成一个最终色。TODO(评审后实现)，现在只是占位签名 */
export function mixColors(_colors: readonly Color[]): Color {
  throw new Error("TODO: mixColors 未实现（骨架阶段故意留空）");
}
