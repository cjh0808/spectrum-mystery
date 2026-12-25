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
import { solve } from "./solver.ts";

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
  readonly pieces: number;
  /** solution 的总步价（摆 1 + 每次转 1），同 par 时用于难度排序 */
  readonly steps: number;
  readonly targets: number;
  readonly beams: number;
  /** 任一把尺子撞了节点上限 ⇒ 结论"未证完"，一律不进候选 */
  readonly truncated: boolean;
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

export function scoreLevel(level: Level): LevelScore {
  const strict = solve(level, { maxCost: SCORE_MAX_COST });
  const blind = solve(level, { ignoreColor: true, maxCost: SCORE_MAX_COST });
  const truncated = strict.hitNodeLimit || blind.hitNodeLimit;

  // 够得着但颜色不对：strict 无解或 blindPar < par
  const colorShortcut =
    !truncated &&
    blind.solved &&
    (!strict.solved || strict.par === null || (blind.par !== null && blind.par < strict.par));

  const replay = replaySolution(level);
  const replayTrace = replay.valid ? safeTrace(level, replay.pieces) : null;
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
  }

  return {
    solvable: strict.solved,
    par: strict.par,
    blindPar: blind.par,
    colorShortcut,
    pieces: level.solution.filter((m) => m.kind === "place").length,
    steps: totalCost(level.solution),
    targets: level.targets.length,
    beams: strict.solved ? strict.beams : (replayTrace?.beams.length ?? 0),
    truncated,
    reasons,
  };
}
