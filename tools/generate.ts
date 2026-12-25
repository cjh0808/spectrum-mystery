/**
 * 关卡生成器 CLI（Node 侧）—— 骨架阶段只有参数解析和"该干什么"的注释。
 *
 * 目标流程（评审后实现）：
 *   随机摆 N 个镜片/棱镜/光斑 -> 用 src/core/trace.ts 求 par -> 按硬闸筛选
 *   -> 用 tools/score.ts 打分 -> 输出候选 JSON 到 src/levels/generated/
 *
 * 运行：node tools/generate.ts --chapter 1 --count 2000
 */

import { MAX_GRID } from "../src/core/index.ts";

const args = process.argv.slice(2);

if (args.length === 0) {
  console.error("用法: node tools/generate.ts --chapter <1-5> --count <候选数>");
  process.exit(2);
}

console.log(`grid 上限 MAX_GRID: ${String(MAX_GRID)}`);
console.log(`参数: ${args.join(" ")}`);

throw new Error("TODO: 生成器未实现（骨架阶段故意留空）—— 先把 trace() 写对，生成器才有意义");
