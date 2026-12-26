/**
 * par 复核的搜索核心（CLI 见 tools/verify-par.ts，测试见 tests/verify-par.test.ts）
 *
 * 只要一句答案："在 stepCost 计价下，成本 ≤ par-1 的通关解存在吗？"
 * 与 tools/lib/solver.ts 的区别：**不做光束格剪枝、不丢 remove**。
 * 动作语义仍由 core/move.ts 定（legalMoves / applyMove / stepCost 本身有测试），
 * 被怀疑的只是求解器那层剪枝。
 */

import { applyMove, createState, evaluate, isSolved, legalMoves, stepCost, type Level, type LevelState } from "../../src/core/index.ts";

export interface ParVerdict {
  readonly id: string;
  readonly par: number;
  /** 找到了更便宜的解法 —— 说明 par 不可信 */
  readonly cheaper: boolean;
  /** 撞节点上限，没搜完 —— 结论只能是"未证完" */
  readonly truncated: boolean;
  readonly nodes: number;
  readonly ms: number;
}

/** 状态的规范化键：只由终局配置决定（步数不进键，否则同配置不同价会被重复展开） */
export function stateKey(state: LevelState): string {
  return JSON.stringify(
    [...state.pieces]
      .map((p) =>
        p.kind === "slit"
          ? `${p.kind}:${p.cell.x},${p.cell.y}:${p.passColor}`
          : p.kind === "mirror"
            ? `${p.kind}:${p.cell.x},${p.cell.y}:${p.rotation}`
            : `${p.kind}:${p.cell.x},${p.cell.y}`,
      )
      .sort(),
  );
}

export function verifyPar(level: Level, maxNodes = 3_000_000): ParVerdict {
  const t0 = Date.now();
  const bound = level.par - 1;
  if (bound < 1) return { id: level.id, par: level.par, cheaper: false, truncated: false, nodes: 0, ms: 0 };

  let nodes = 0;
  const seen = new Set<string>();

  const dfs = (state: LevelState, cost: number): "found" | "none" | "capped" => {
    if (isSolved(state)) return "found";
    const key = `${cost}|${stateKey(state)}`;
    if (seen.has(key)) return "none";
    seen.add(key);
    nodes += 1;
    if (nodes > maxNodes) return "capped";
    for (const move of legalMoves(level, state)) {
      const next = cost + stepCost(move);
      if (next > bound) continue;
      // applyMove 只改 pieces/steps，不跑评估；isSolved 读 state.lastTrace，所以必须过 evaluate
      const verdict = dfs(evaluate(level, applyMove(level, state, move)), next);
      if (verdict !== "none") return verdict;
    }
    return "none";
  };

  const verdict = dfs(createState(level), 0);
  return {
    id: level.id,
    par: level.par,
    cheaper: verdict === "found",
    truncated: verdict === "capped",
    nodes,
    ms: Date.now() - t0,
  };
}

/** 按 level.solution 重放一遍，确认它真的通关（防止 verify 的 trace 口径和游戏不同） */
export function replaySolved(level: Level): boolean {
  let state = createState(level);
  for (const move of level.solution) state = evaluate(level, applyMove(level, state, move));
  return isSolved(state);
}
