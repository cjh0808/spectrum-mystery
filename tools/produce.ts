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
import { generateBatch, type Candidate } from "./lib/generate.ts";
import { RULESET_VERSION, type Color, type Level } from "../src/core/index.ts";

interface Intent {
  readonly par: number;
  /** 镜片预算（不含冗余） */
  readonly mirrors: number;
  readonly prisms: number;
  /** 冗余片数（镜片预算 = mirrors + slack） */
  readonly slack: number;
  /** 目标数 */
  readonly targets: number;
}

const P = (
  par: number,
  mirrors: number,
  prisms: number,
  slack: number,
  targets = 1,
): Intent => ({ par, mirrors, prisms, slack, targets });

const CHAPTER_DEFS: ReadonlyArray<{
  readonly name: string;
  readonly grid: { readonly w: number; readonly h: number };
  readonly source: Color;
  readonly intents: readonly Intent[];
}> = [
  {
    name: "窗",
    grid: { w: 5, h: 5 },
    source: "red",
    intents: [
      P(2, 1, 0, 1), P(3, 2, 0, 1), P(3, 2, 0, 1), P(3, 3, 0, 2), P(3, 2, 0, 1),
      P(4, 2, 0, 1), P(4, 3, 0, 1), P(4, 3, 0, 1), P(4, 3, 0, 1), P(2, 1, 0, 1),
    ],
  },
  {
    name: "走廊",
    grid: { w: 6, h: 6 },
    source: "white",
    intents: [
      P(3, 2, 1, 1), P(3, 1, 1, 1), P(4, 2, 1, 1), P(4, 2, 1, 1, 2), P(4, 2, 1, 1),
      P(5, 3, 1, 1), P(4, 2, 2, 1), P(5, 4, 1, 1, 2), P(5, 4, 1, 1, 2), P(4, 3, 1, 1),
    ],
  },
  {
    name: "书房",
    grid: { w: 6, h: 6 },
    source: "white",
    intents: [
      P(4, 3, 1, 1), P(4, 3, 1, 1), P(5, 3, 1, 1), P(5, 4, 1, 1), P(5, 4, 1, 1, 2),
      P(5, 4, 1, 1), P(5, 5, 1, 1), P(5, 5, 2, 1, 2), P(5, 2, 1, 0), P(3, 2, 1, 1),
    ],
  },
  {
    name: "储藏室",
    grid: { w: 7, h: 7 },
    source: "white",
    intents: [
      P(4, 3, 1, 0), P(4, 3, 1, 0), P(5, 3, 1, 0), P(4, 3, 1, 0), P(5, 4, 1, 0, 2),
      P(5, 4, 1, 0, 2), P(5, 4, 1, 0), P(5, 4, 1, 0), P(6, 5, 1, 0), P(3, 1, 0, 0),
    ],
  },
  {
    name: "阁楼",
    grid: { w: 7, h: 7 },
    source: "white",
    intents: [
      P(5, 3, 1, 0), P(5, 4, 1, 0), P(5, 3, 1, 0), P(5, 4, 1, 0), P(5, 3, 1, 1),
      P(6, 5, 2, 0, 3), P(6, 4, 2, 0, 3), P(6, 5, 2, 0, 3), P(6, 6, 2, 0, 3), P(2, 1, 1, 0),
    ],
  },
];

const POOL_PER_LEVEL = 6;
const POOL_MAX_SEED_TRIES = 240;
/** 第 3 章 4 关起：颜色必须承重（docs/03 §10.5 的显式闸） */
const gateOf = (chapter: number, index: number): boolean => chapter === 3 && index >= 4;

const levelId = (chapter: number, index: number): string => `${chapter}-${index}`;

/** 布局指纹：墙/源/靶/预置物；跨关去重 */
const layoutKey = (level: Level): string =>
  JSON.stringify([level.walls, level.sources, level.targets, level.fixedPieces]);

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
  return clean(
    generateBatch(
      {
        chapter,
        grid: def.grid,
        seed: (chapter * 10007 + index * 7919 + salt * 104_729) >>> 0,
        sourceColors: [def.source],
        targetCount: intent.targets,
        distinctTargetColors: intent.targets > 1,
        budget: { mirrors, prisms: intent.prisms, slits: 0 },
        maxPieces: mirrors,
        pieceRange: [1, mirrors],
        parRange: [1, 8],
        allowPrisms: intent.prisms,
        preferExtraColors: chapter >= 2 && intent.prisms > 0,
        requireColorGate: gate,
      },
      count,
      { maxSeedTries: POOL_MAX_SEED_TRIES },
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
  const started = Date.now();

  CHAPTER_DEFS.forEach((def, ci) => {
    const chapter = ci + 1;
    const t0 = Date.now();
    let ok = 0;
    def.intents.forEach((intent, li) => {
      const index = li + 1;
      const gate = gateOf(chapter, index);
      // 硬闸关更贵：小池；普通关：按意图独立小池（布局不重复由 used 兜底）
      let picked: Candidate | undefined;
      for (let salt = 0; salt < 3; salt += 1) {
        const cands = pool(def, chapter, index, intent, gate, gate ? 14 : POOL_PER_LEVEL * 4, salt);
        const fresh = cands.filter((c) => !used.has(layoutKey(c.level)));
        const next = bestOf(fresh, intent);
        if (next === undefined) continue;
        if (picked === undefined) picked = next;
        else {
          const gapNow = Math.abs((next.score.par ?? 0) - intent.par);
          const gapPrev = Math.abs((picked.score.par ?? 0) - intent.par);
          if (gapNow < gapPrev || (gapNow === gapPrev && next.score.pieces > picked.score.pieces)) picked = next;
        }
        if (Math.abs((picked.score.par ?? 0) - intent.par) <= 1) break;
      }
      if (picked === undefined) {
        console.error(`  ✗ ${levelId(chapter, index)}：没产出（要么 ${gate ? "带闸 " : ""}池空，要么布局全重复）`);
        return;
      }
      used.add(layoutKey(picked.level));
      const level: Level = {
        ...picked.level,
        id: levelId(chapter, index),
        title: `【${def.name}】${levelId(chapter, index)}`,
        chapter,
        par: picked.score.par ?? picked.level.par,
        budget: {
          mirrors: intent.mirrors + intent.slack,
          prisms: intent.prisms,
          slits: 0,
        },
      };
      const gap = Math.abs((level.par ?? 0) - intent.par);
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
}

main();
