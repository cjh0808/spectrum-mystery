/**
 * 关卡清单 —— 现在只有一个手写的占位关，用来验证渲染链路。
 *
 * 正式的 50 关由 tools/generate.ts 生成成 JSON（含 solution 与 par），再由这里导入；
 * 骨架阶段不写真实关卡：没有求解器就没法保证"有解"，手写关卡等于赌。
 */

import { RULESET_VERSION, type Level } from "../core/index.ts";
import { GENERATED_LEVELS } from "./levels.generated.ts";

export const PLACEHOLDER_LEVEL: Level = {
  id: "smoke-01",
  chapter: 0,
  title: "占位关（验证渲染链路，不是真关卡）",
  rulesetVersion: RULESET_VERSION,
  grid: { w: 10, h: 10 },
  walls: [
    { x: 4, y: 3 },
    { x: 4, y: 4 },
    { x: 4, y: 5 },
  ],
  sources: [{ cell: { x: 1, y: 4 }, dir: 0, color: "red" }],
  targets: [{ cell: { x: 8, y: 4 }, color: "yellow" }],
  fixedPieces: [],
  budget: { mirrors: 2, prisms: 1, slits: 0 },
  // 占位关没有解：这两个字段是 0，真正的关卡由生成器写入
  par: 0,
  solution: [],
};

/** 五章关卡：由 `npm run produce` 产出（tools/produce.ts → levels.generated.ts） */
export const CHAPTERS: readonly (readonly Level[])[] = [1, 2, 3, 4, 5].map((chapter) =>
  GENERATED_LEVELS.filter((level) => level.chapter === chapter),
);
