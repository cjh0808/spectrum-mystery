/**
 * 难度打分 CLI（Node 侧）—— 骨架阶段只有说明与 core 加载冒烟。
 *
 * 五个旋钮（2026-12-25 锁定）：par / 首步合法分支 / colorGate / 冗余 slack / decoy 数。
 * 三把尺子（启发式智能体）：贪心、只看局部、无视颜色。
 *
 * 运行：node tools/score.ts --selftest
 *       node tools/score.ts --level src/levels/generated/ch1-01.json
 */

import { RULESET_VERSION, mixColors, reflect } from "../src/core/index.ts";

const args = process.argv.slice(2);

if (args.includes("--selftest")) {
  console.log(`RULESET_VERSION: ${RULESET_VERSION}`);
  console.log(`reflect(0, "/"): ${String(reflect(0, "/"))}`);
  console.log(`mixColors(["red","green"]): ${String(mixColors(["red", "green"]))}`);
} else {
  throw new Error("TODO: 打分器未实现（骨架阶段故意留空）");
}
