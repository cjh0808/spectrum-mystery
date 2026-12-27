/**
 * 50 关生产脚本 —— 按 docs/01 §5 的逐关设计意图生成、打分、择优。
 *
 * 用法：`npm run produce`（直接 node 跑 .ts，不依赖构建）
 * 产出：`src/levels/levels.generated.ts`（50 关，含 solution 与 par）
 *
 * 纪律（docs/01 §3 + docs/03 §10）：
 * - 每关只写"设计意图 + 旋钮"，布局由生成器产、求解器打分；脚本里**不许手写格子**。
 * - 第 3 章 4 关起颜色必须承重：逐关跑带 `requireColorGate` 的候选池（显式闸，见 docs/03 §10.5）。
 * - 择优口径：par 贴近意图 > 摆件多（更难）> 种子序稳定；同布局只用一次。
 * - 生成不出/par 偏差：照实打印，不静默降级。
 */

import { writeFileSync } from "node:fs";
import { generateBatch, generateCorridor, type Candidate } from "./lib/generate.ts";
import { RULESET_VERSION, type Level } from "../src/core/index.ts";
import { CHAPTER_DEFS, gateOf, levelId, type Intent } from "./lib/intents.ts";

const POOL_PER_LEVEL = 6;
const POOL_MAX_SEED_TRIES = 240;
/** 布局指纹：墙/源/靶/预置物；跨关去重 */
const layoutKey = (level: Level): string =>
  JSON.stringify([level.walls, level.sources, level.targets, level.fixedPieces]);
/**
 * 解指纹：布局指纹只看"墙/源/靶"，装饰墙不同的两关可以逐字节共用同一套解法
 * （5-1 与 5-5 曾经就是：一样的光源、一样的蓝靶、一样的"摆镜+转两下+摆棱镜"）。
 * 同一套动作序列只允许出场一次，否则 50 关里会出现"换皮关"。
 */
const solutionKey = (level: Level): string => JSON.stringify(level.solution);

const clean = (cands: readonly Candidate[]): Candidate[] =>
  cands.filter((c) => c.score.reasons.length === 0 && (c.score.par ?? 0) > 0);

function pool(
  def: (typeof CHAPTER_DEFS)[number],
  chapter: number,
  index: number,
  intent: Intent,
  gate: boolean,
  count: number,
  salt = 0,
): Candidate[] {
  const mirrors = intent.mirrors + intent.slack;
  // 给定装置关必须用白光源（红光源进棱镜不分色），其余关用章节光源
  const source = intent.source ?? def.source;
  return clean(
    generateBatch(
      {
        chapter,
        grid: def.grid,
        seed: (chapter * 10007 + index * 7919 + salt * 104_729) >>> 0,
        sourceColors: [source],
        targetCount: intent.targets,
        distinctTargetColors: intent.targets > 1,
        budget: { mirrors, prisms: intent.prisms, slits: 0 },
        maxPieces: mirrors,
        pieceRange: [1, mirrors],
        parRange: [1, 8],
        allowPrisms: intent.prisms,
        ...(intent.fixedPrism === true ? { fixedFirstPrism: true, allowPrisms: 1 } : {}),
        preferExtraColors: chapter >= 2 && intent.prisms > 0,
        mixingTargets: intent.mixing ? 1 : 0,
        ...(intent.mixing ? { mixingColors: intent.mixing } : {}),
        requireColorGate: gate,
        wallDensity: intent.wallDensity,
        // 6 步以上按长链模式造：不许提前收手，摆镜概率拉高（见 generate.ts）
        ...(intent.par >= 6 ? { longPath: true } : {}),
      },
      count,
      { maxSeedTries: intent.par >= 6 ? Math.ceil(POOL_MAX_SEED_TRIES / 2) : POOL_MAX_SEED_TRIES },
    ),
  );
}

function bestOf(cands: readonly Candidate[], intent: Intent): Candidate | undefined {
  return [...cands].sort(
    (a, b) =>
      Math.abs((a.score.par ?? 0) - intent.par) - Math.abs((b.score.par ?? 0) - intent.par) ||
      b.score.pieces - a.score.pieces ||
      Number(b.score.colorRequired) - Number(a.score.colorRequired),
  )[0];
}

function main(): void {
  if (!RULESET_VERSION.startsWith("2026-12-25")) {
    throw new Error(`rulesetVersion 变了（${RULESET_VERSION}），生产前先复核 docs/03`);
  }
  const out: Level[] = [];
  const used = new Set<string>();
  const usedSolutions = new Set<string>();
  const gaps: string[] = [];
  const started = Date.now();

  CHAPTER_DEFS.forEach((def, ci) => {
    const chapter = ci + 1;
    const t0 = Date.now();
    let ok = 0;
    def.intents.forEach((intent, li) => {
      const index = li + 1;
      // 颜色承重闸只对有颜色的关有意义：白靶/无棱镜关跳过（否则必空池）
      // 混色关不能用 ignoreColor 闸验收（色盲模式下白束直达靶格也算"够得着"，见 docs/03 §10.5）
      const gate = gateOf(chapter) && intent.prisms > 0 && !intent.mixing;
      // 硬闸关更贵：小池；普通关：按意图独立小池（布局不重复由 used 兜底）
      let picked: Candidate | undefined;
      if (intent.corridor === true) {
        // 走廊关由墙决定布局，一个种子一趟；budget 用求解器实际用掉的片数
        const built =
          generateCorridor(
            {
              chapter,
              grid: def.grid,
              seed: (chapter * 10007 + index * 7919) >>> 0,
              sourceColors: [intent.source ?? def.source],
              budget: { mirrors: intent.par, prisms: 0, slits: 0 },
              maxPieces: intent.par,
              parTarget: intent.par,
              parRange: [intent.par, intent.par],
              wallDensity: 0,
              ...(intent.fixedPrism === true ? { fixedPrism: true } : {}),
            },
            (chapter * 10007 + index * 7919) >>> 0,
          ) ?? undefined;
        if (built !== undefined && !used.has(layoutKey(built.level)) && !usedSolutions.has(solutionKey(built.level))) {
          picked = built;
        }
      } else {
        for (let salt = 0; salt < 3; salt += 1) {
          const cands = pool(
            def,
            chapter,
            index,
            intent,
            gate,
            gate ? 10 : intent.par >= 6 ? POOL_PER_LEVEL : POOL_PER_LEVEL * 4,
            salt,
          );
          // 第 4 章起墙是承重机制：没有墙的候选不收（2/3 章的墙只是装饰，允许缺）
          const fresh = cands.filter(
            (c) =>
              !used.has(layoutKey(c.level)) &&
              !usedSolutions.has(solutionKey(c.level)) &&
              (chapter < 4 || c.level.walls.length > 0) &&
              // 混色关的替身闸：棱镜清零后必须不可解（ignoreColor 闸对复合色靶无效，见 docs/03 §9）
              (!intent.mixing || c.score.prismRequired),
          );
          const next = bestOf(fresh, intent);
          if (next === undefined) continue;
          if (picked === undefined) {
            picked = next;
          } else {
            const gapNow = Math.abs((next.score.par ?? 0) - intent.par);
            const gapPrev = Math.abs((picked.score.par ?? 0) - intent.par);
            if (gapNow < gapPrev || (gapNow === gapPrev && next.score.pieces > picked.score.pieces)) picked = next;
          }
          if (Math.abs((picked.score.par ?? 0) - intent.par) <= 1) break;
        }
      }
      if (picked === undefined) {
        gaps.push(`${levelId(chapter, index)}（没产出）`);
        console.error(`  ✗ ${levelId(chapter, index)}：没产出（要么 ${gate ? "带闸 " : ""}池空，要么布局全重复）`);
        return;
      }
      used.add(layoutKey(picked.level));
      usedSolutions.add(solutionKey(picked.level));
      const level: Level = {
        ...picked.level,
        id: levelId(chapter, index),
        title: `【${def.name}】${levelId(chapter, index)}`,
        chapter,
        par: picked.score.par ?? picked.level.par,
        budget:
          intent.corridor === true
            ? picked.level.budget
            : {
                mirrors: intent.mirrors + intent.slack,
                prisms: intent.prisms,
                slits: 0,
              },
      };
      const gap = Math.abs((level.par ?? 0) - intent.par);
      if (gap > 1) gaps.push(`${level.id}（意图 ${intent.par} 实得 ${level.par}）`);
      const pieces = level.solution.filter((m) => m.kind === "place").length;
      console.log(
        `  ${gap === 0 ? "✓" : "△"} ${level.id}  par=${level.par}${gap ? `（意图 ${intent.par}，差 ${gap}）` : ""}` +
          ` pieces=${pieces} targets=${level.targets.length}${gate ? " gate" : ""}`,
      );
      out.push(level);
      ok += 1;
    });
    console.log(`第 ${chapter} 章 ${def.name}：${ok}/10，${((Date.now() - t0) / 1000).toFixed(1)} s`);
  });

  out.sort((a, b) => a.chapter - b.chapter || Number(a.id.split("-")[1]) - Number(b.id.split("-")[1]));
  if (out.length < 50) console.error(`\n⚠ 还差 ${50 - out.length} 关未产出`);
  if (gaps.length > 0) {
    console.error(`\n✗ ${gaps.length} 处没达到意图（par 偏差 ≤1 才允许落盘发布）：\n  ${gaps.join("\n  ")}`);
  }

  // 落盘是发布动作：产出不全或没达到意图时一律不写，旧产物原样留着。
  // 否则一次"半成品重跑"就会静默覆盖已提交的 levels.generated.ts（只靠 exitCode 提醒，CI 之外没人看）。
  if (out.length < 50 || gaps.length > 0) {
    console.error(
      `\n✗ 拒绝落盘：${out.length}/50 关产出、${gaps.length} 处未达意图。\n` +
        "  请先修生成参数或改意图上限，再重跑 `npm run produce`；src/levels/levels.generated.ts 未被改动。",
    );
    process.exit(1);
  }

  const file = `/**
 * 自动生成，别手改 —— 由 \`npm run produce\` 产出（tools/produce.ts）。
 * 依据：docs/01_50关难度曲线草案.md §5 + docs/03_判定契约.md；rulesetVersion ${RULESET_VERSION}
 * 生成日期：${new Date().toISOString().slice(0, 10)}
 */

import type { Level } from "../core/index.ts";

export const GENERATED_LEVELS: readonly Level[] = [
${out.map((level) => `  ${JSON.stringify(level)},`).join("\n")}
];
`;
  writeFileSync(new URL("../src/levels/levels.generated.ts", import.meta.url), file, "utf8");
  console.log(`\n完成：${out.length} 关，${((Date.now() - started) / 1000).toFixed(1)} s`);
  if (gaps.length > 0) process.exitCode = 1;
}

main();
