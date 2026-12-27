/**
 * 逐关设计意图的**唯一源**（docs/01 §5）。
 *
 * 生产脚本（tools/produce.ts）与测试（tests/levels.test.ts）都从这里读——
 * 意图只写一处，测试才能"照意图验收"，而不是拿产出的实测区间回填自证。
 *
 * 修改本文件 = 改 50 关的设计意图，必须同步 `npm run produce` 重产并让
 * `tests/levels.test.ts`（par 偏差 ≤1、机制承重）通过。
 */

import type { Color } from "../../src/core/index.ts";

export interface Intent {
  readonly par: number;
  /** 镜片预算（不含冗余） */
  readonly mirrors: number;
  readonly prisms: number;
  /** 冗余片数（镜片预算 = mirrors + slack） */
  readonly slack: number;
  /** 目标数 */
  readonly targets: number;
  /** 随机墙密度（0 = 无墙） */
  readonly wallDensity: number;
  /** 混色靶：要求靶色是这些颜色的叠色（如 yellow = 红+绿），由双光路构造 */
  readonly mixing?: readonly Color[];
  /** 光源色，缺省用章节的 `source`（给定装置关要用白光源才分得出色） */
  readonly source?: Color;
  /** 给定装置关：预置一片棱镜由关卡提供，玩家只能摆镜面（docs/04 方案甲） */
  readonly fixedPrism?: boolean;
  /** 走廊关：墙把棋盘挖成单条走廊，每个拐角都要玩家摆镜转向（par = 拐角数 + 朝向代价） */
  readonly corridor?: true;
}

export interface ChapterDef {
  readonly name: string;
  readonly grid: { readonly w: number; readonly h: number };
  readonly source: Color;
  readonly intents: readonly Intent[];
}

const P = (
  par: number,
  mirrors: number,
  prisms: number,
  slack: number,
  targets = 1,
  wallDensity = 0,
  mixing?: readonly Color[],
): Intent => ({ par, mirrors, prisms, slack, targets, wallDensity, ...(mixing ? { mixing } : {}) });

/**
 * 给定装置关：白光源 + **关卡预置的棱镜**，玩家只摆镜面把侧束并回靶上。
 * 用在第 1 章末两关——先把"棱镜会把白分成红/绿/蓝"演示一遍，第 2 章再让玩家自己摆棱镜。
 */
const G = (par: number, mirrors: number, slack: number, mixing: Color): Intent => ({
  ...P(par, mirrors, 0, slack, 1, 0, [mixing]),
  source: "white",
  fixedPrism: true,
});

/**
 * 走廊关：关卡自带墙，光束从走廊头进、靶在走廊尾，每个拐角都要玩家摆镜。
 * par 直接由"拐角数 + 各拐角镜面朝向代价"决定，是最诚实的长链关（没有捷径可绕）。
 */
const C = (par: number, fixedPrism = false): Intent => ({
  par,
  mirrors: par,
  prisms: 0,
  slack: 0,
  targets: 1,
  wallDensity: 0,
  corridor: true,
  ...(fixedPrism ? { fixedPrism: true, source: "white" } : {}),
});

export const CHAPTER_DEFS: readonly ChapterDef[] = [
  {
    name: "窗",
    grid: { w: 5, h: 5 },
    source: "red",
    // 教学章：转折、多段；无墙、玩家不摆棱镜；末两关是"给定装置关"（预置棱镜演示分色）
    intents: [
      P(2, 1, 0, 1), P(3, 2, 0, 1), P(3, 2, 0, 1), P(3, 3, 0, 2), P(3, 2, 0, 1),
      P(4, 2, 0, 1), P(4, 3, 0, 1), P(4, 3, 0, 1), G(4, 2, 1, "yellow"), G(4, 2, 1, "magenta"),
    ],
  },
  {
    name: "走廊",
    grid: { w: 6, h: 6 },
    source: "white",
    // 引入棱镜与目标色；墙密度 0.06 逼出第一处绕行
    intents: [
      P(4, 3, 1, 1, 1, 0.06), P(4, 2, 1, 1, 1, 0.06), P(4, 2, 1, 1, 1, 0.06),
      P(4, 2, 1, 1, 2, 0.06), P(4, 2, 1, 1, 1, 0.06), P(5, 3, 1, 1, 1, 0.06),
      P(4, 2, 2, 1, 1, 0.06), P(5, 4, 1, 1, 2, 0.06), P(5, 4, 1, 1, 2, 0.06),
      P(4, 3, 1, 1, 1, 0.06),
    ],
  },
  {
    name: "书房",
    grid: { w: 6, h: 6 },
    source: "white",
    // 双目标与多镜片；墙 0.08；前 3 关用混色靶（红+绿=黄、红+蓝=洋红），引入颜色叠加这条暗规则
    intents: [
      P(4, 3, 1, 1, 1, 0.08, ["yellow"]), P(4, 3, 1, 1, 1, 0.08, ["yellow"]), P(4, 3, 1, 1, 1, 0.08, ["magenta"]),
      P(5, 4, 1, 1, 1, 0.08), P(5, 4, 1, 1, 2, 0.08), P(5, 4, 1, 1, 1, 0.08),
      P(5, 3, 2, 1, 1, 0.08), P(5, 3, 2, 1, 2, 0.08), P(5, 2, 1, 0, 1, 0.08),
      P(3, 2, 1, 1, 1, 0.08),
    ],
  },
  {
    name: "储藏室",
    grid: { w: 8, h: 8 },
    source: "white",
    // 绕障章：前半段随机墙（0.12）逼出绕行，后半段换成走廊关——par 6/6/7/7/8
    intents: [
      P(4, 3, 1, 0, 1, 0.12), P(4, 3, 1, 0, 1, 0.12), P(5, 4, 1, 0, 1, 0.12),
      P(5, 4, 1, 0, 1, 0.12), P(5, 4, 1, 0, 2, 0.12), C(6), C(6), C(7), C(7), C(8),
    ],
  },
  {
    name: "阁楼",
    grid: { w: 9, h: 9 },
    source: "white",
    // 收官章：9×9 棋盘，前半段随机墙 + 多目标，后半段走廊长链；5-10 收官关带预置棱镜（白→红）
    intents: [
      P(5, 4, 1, 0, 1, 0.12), P(5, 5, 2, 0, 2, 0.12), P(5, 5, 2, 0, 2, 0.12),
      P(6, 6, 2, 0, 2, 0.12), P(6, 6, 2, 0, 3, 0.12), C(7), C(7), C(8), C(8), C(8, true),
    ],
  },
];

/** 第 2 章起：颜色必须承重（docs/03 §10.5 的显式闸） */
export const gateOf = (chapter: number): boolean => chapter >= 2;

export const levelId = (chapter: number, index: number): string => `${chapter}-${index}`;
