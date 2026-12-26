/**
 * par 独立复核 CLI —— 不算 par，只回答一句："有没有比我更便宜的解法？"
 *
 * 为什么要独立一把尺子（2026-12-26 外部评审记）：
 * `tests/levels.test.ts` 的"par-1 步不可解"用的是**同一套**求解器，
 * 而那个求解器会剪掉"当前光束没照到的格子"、还会丢掉 `remove`——
 * 拿它证明它自己，等于没证明。这里换成"只借 move.ts 的合法动作与计价，
 * 但搜索空间不剪枝"的 IDDFS（核心在 tools/lib/verify.ts）。
 *
 * 用法：
 *   npm run verify:par                 # 每章抽 par 最小的一关
 *   npx tsx tools/verify-par.ts 5-10 4-6
 *
 * 口径：bound = par - 1；输出 `truncated` 必须一并看——找不到 ≠ 证明。
 * 本脚本永远不写文件。
 */

import { CHAPTERS } from "../src/levels/manifest.ts";
import { replaySolved, verifyPar } from "./lib/verify.ts";

const ALL = CHAPTERS.flat();
const args = process.argv.slice(2);
const all = args.includes("--all");
const wanted = args.filter((a) => a !== "--all");
const targets =
  all
    ? ALL
    : wanted.length > 0
    ? ALL.filter((l) => wanted.includes(l.id))
    : [1, 2, 3, 4, 5].flatMap((ch) =>
        ALL.filter((l) => l.chapter === ch)
          .sort((a, b) => a.par - b.par)
          .slice(0, 1),
      );

const missing = wanted.filter((id) => !ALL.some((l) => l.id === id));
if (missing.length > 0) console.error(`⚠ 关号不存在：${missing.join(",")}`);

let bad = 0;
let capped = 0;
for (const level of targets) {
  const v = verifyPar(level);
  if (v.cheaper) bad += 1;
  if (v.truncated) capped += 1;
  const mark = v.cheaper ? "✗ 有更便宜的解法" : v.truncated ? "△ 撞节点上限，未证完" : "✓ 找不到更便宜的解";
  console.log(`${level.id}  par=${v.par}  ${mark}  nodes=${v.nodes}  ${v.ms} ms`);
}

console.log(
  `\n复核 ${targets.length} 关：${bad} 关发现反例，${capped} 关未证完。` +
    (bad > 0 ? "  → 这些关的 par 不可信，必须修。" : "  → 抽样范围内没有反例（不是全库证明）。"),
);

const unreplayable = targets.filter((level) => !replaySolved(level));
if (unreplayable.length > 0) {
  console.error(`✗ 解法重放不通关：${unreplayable.map((l) => l.id).join(",")}`);
}
if (bad > 0 || unreplayable.length > 0) process.exitCode = 1;
