/**
 * 关卡打分与硬闸（Node 侧）—— 用两把尺子量一关，不靠目测判断难度。
 *
 * - 严格尺子：solve(level, { maxCost: 20 }) 给出 solvable / par；
 * - 无视颜色尺子：solve(level, { ignoreColor: true, maxCost: 20 }) 问"光够不够得着"；
 *   若 blind 有解而 strict 无解或更贵，说明存在"够得着但颜色不对"的捷径，颜色暗规则被架空。
 *
 * 所有 solve 都带 maxCost 上界（不许无界搜索）；上限 20 足够前 3 章。
 */

import {
  applyMove,
  createState,
  totalCost,
  trace,
  type Level,
  type PlacedPiece,
  type TraceResult,
} from "../../src/core/index.ts";
import { solve, type SolveResult } from "./solver.ts";

/** 打分求解的步价上界（前 3 章足够；超过即当作不可解拒绝） */
const SCORE_MAX_COST = 20;

export interface LevelScore {
  readonly solvable: boolean;
  readonly par: number | null;
  readonly blindPar: number | null;
  /**
   * 颜色机制放行模式下更便宜（或严格无解）⇒ 颜色规则可能被架空。
   * 注意：`ignoreColor` 同时关闭棱镜扇出、放开狭缝，是"颜色机制整体放行"，
   * 只能当上界探测（真捷径），不是反证；任何截断都 fail-closed（见 `truncated`）。
   */
  readonly colorShortcut: boolean;
  /** 颜色规则承重：严格可解，而"颜色机制放行"被证成不可解（第 3 章硬闸要的正是这个） */
  readonly colorRequired: boolean;
  /** 同价色盲解存在（blind.par === par）：颜色没起作用的另一种凑法，属于"装饰关" */
  readonly colorTie: boolean;
  /** 混色关的替身闸：棱镜预算归零后不可解（色盲闸对复合色靶无效，见 docs/03 §9） */
  readonly prismRequired: boolean;
  readonly pieces: number;
  /** solution 的总步价（摆 1 + 每次转 1），同 par 时用于难度排序 */
  readonly steps: number;
  readonly targets: number;
  readonly beams: number;
  /** 任一把尺子撞了节点上限 ⇒ 结论"未证完"，一律不进候选 */
  readonly truncated: boolean;
  /** "颜色机制放行"尺子是否可解（第 3 章硬闸要看它是不是 false） */
  readonly blindSolved: boolean;
  /**
   * 色盲尺子这次到底跑了没有。`blind: false` 时它没跑，
   * 那么 colorRequired / colorTie 只能是 false（"没测"不等于"已证承重"）。
   */
  readonly blindTested: boolean;
  readonly reasons: readonly string[];
}

/** 重放 level.solution，拿到终局布局；畸形动作不抛出，改由 reasons 拒绝 */
function replaySolution(level: Level): { pieces: PlacedPiece[]; valid: boolean } {
  try {
    let state = createState(level);
    for (const move of level.solution) state = applyMove(level, state, move);
    return { pieces: [...state.pieces], valid: true };
  } catch {
    return { pieces: [], valid: false };
  }
}

function safeTrace(level: Level, pieces: readonly PlacedPiece[]): TraceResult | null {
  try {
    return trace(level, pieces);
  } catch {
    return null;
  }
}

export function scoreLevel(
  level: Level,
  opts: { maxCost?: number; strict?: SolveResult; blindMaxNodes?: number; blind?: boolean } = {},
): LevelScore {
  // 生成器会用「已知解代价」当上界，避免棱镜关在 maxCost=20 上炸开
  const maxCost = Math.min(opts.maxCost ?? SCORE_MAX_COST, SCORE_MAX_COST);
  // 生成器已经为反证 par 跑过一次严格解：同一 level、同一上界，直接复用，别白跑一遍 Dijkstra
  const strict = opts.strict ?? solve(level, { maxCost });
  // "颜色规则是否承重"只看**能否用同样或更少的步数绕开颜色**：
  // 所以色盲尺子的上界收到严格解的 par——更高价的色盲解不影响最优性，不算捷径。
  const blindBound = strict.solved && strict.par !== null ? strict.par : maxCost;
  // 生成期色盲尺子可以收紧节点上限：证不出来就当"未证完"拒收（fail-closed），比让单关吃几十秒强
  // `blind: false` 时干脆不跑（生成器未开颜色闸时省掉这一遍 Dijkstra），相关结论全部置 false + null
  const blindTested = opts.blind !== false;
  const blind =
    !blindTested
      ? ({ solved: false, par: null, moves: null, beams: 0, nodes: 0, hitCostLimit: false, hitNodeLimit: false, truncated: false, assumed: "colorblind" } satisfies SolveResult)
      : solve(level, { ignoreColor: true, maxCost: blindBound, maxNodes: opts.blindMaxNodes });
  const truncated = strict.hitNodeLimit || blind.hitNodeLimit;

  // 没跑色盲尺子就没有"颜色承重"结论：未测 ≠ 已证（曾经这里会把没测当成 true）
  const colorRequired = blindTested && !truncated && strict.solved && !blind.solved;
  const colorTie =
    blindTested && !truncated && strict.solved && blind.solved && blind.par === strict.par;

  // 够得着但颜色不对：strict 无解或 blindPar < par
  const colorShortcut =
    !truncated &&
    blind.solved &&
    (!strict.solved || strict.par === null || (blind.par !== null && blind.par < strict.par));

  const replay = replaySolution(level);
  const replayTrace = replay.valid ? safeTrace(level, replay.pieces) : null;
  // 混色关专用：把棱镜预算清零再解一次，证"没有棱镜就通不了"（ignoreColor 闸对复合色靶无效）
  // 只要这关里有棱镜（玩家能摆的，或关卡预置的"给定装置"），就都得证"没有棱镜通不了"。
  const hasPrism = level.budget.prisms > 0 || level.fixedPieces.some((p) => p.kind === "prism");
  const prismRequired =
    strict.solved && strict.par !== null && hasPrism
      ? (() => {
          // 预置棱镜也要一起摘掉：只清预算会留下 given 的那片，等于没消去机制
          const noPrism: Level = {
            ...level,
            budget: { ...level.budget, prisms: 0 },
            fixedPieces: level.fixedPieces.filter((p) => p.kind !== "prism"),
          };
          const r = solve(noPrism, { maxCost: strict.par ?? maxCost, maxNodes: 20_000 });
          // 只关心"≤par 内有没有解"：hitCostLimit 表示有更贵的路被挡在门外，不削弱有界证明；
          // 真正的不确定性只有 hitNodeLimit（状态没展开完）
          return !r.hitNodeLimit && !r.solved;
        })()
      : false;
  const reasons: string[] = [];

  if (truncated) {
    // 截断不是"无解"，更不是"有捷径"——没证完就拒，不猜
    reasons.push("求解截断（节点上限），未证完");
  } else if (!strict.solved || strict.par === null) {
    reasons.push("无解（严格模式 20 步内无解）");
    if (colorShortcut) reasons.push("存在颜色捷径（颜色机制放行后更便宜）");
  } else if (strict.par === 0) {
    reasons.push("par 为 0（直线白送）");
  } else if (!replay.valid || replayTrace === null) {
    reasons.push("solution 无法重放");
  } else {
    const miss = replayTrace.hits.find((h) => !h.matched);
    if (miss !== undefined) {
      if (miss.reason === "none") reasons.push(`目标未命中（${miss.required} 光没到）`);
      else if (miss.reason === "color-mismatch") reasons.push(`目标颜色不符（要 ${miss.required}，到的是 ${miss.actual ?? "无"}）`);
      else reasons.push(`目标颜色混错（${miss.actual ?? "非法叠色"}）`);
    }
    // 严格可解也要记下"颜色机制放行后更便宜"：门禁会据此拒收，诊断信息不能只在无解分支出现
    if (colorShortcut) reasons.push("存在颜色捷径（颜色机制放行后更便宜）");
  }

  return {
    solvable: strict.solved,
    par: strict.par,
    blindPar: blind.par,
    colorShortcut,
    colorRequired,
    colorTie,
    prismRequired,
    blindSolved: blind.solved,
    blindTested,
    pieces: level.solution.filter((m) => m.kind === "place").length,
    steps: totalCost(level.solution),
    targets: level.targets.length,
    beams: strict.solved ? strict.beams : (replayTrace?.beams.length ?? 0),
    truncated,
    reasons,
  };
}
