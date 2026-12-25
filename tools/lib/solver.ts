/**
 * 成本有界 Dijkstra 求解器 —— 只读调用 core 的合法动作、状态推进与光线判定，
 * 保证"游戏能走的路"与"求解器算出的 par"是同一套规则。
 */

import {
  MAX_BOUNCES,
  applyMove,
  createState,
  isSolved,
  legalMoves,
  stepCost,
  trace,
  type Level,
  type LevelState,
  type Move,
  type PlacedPiece,
} from "../../src/core/index.ts";

export interface SolveOptions {
  /** 允许的最贵解（步价），默认 Infinity */
  readonly maxCost?: number;
  /** 搜索节点（trace 调用次数）上限，默认 200_000 */
  readonly maxNodes?: number;
  /** 第二把尺子：忽略颜色只问"光够不够得着" */
  readonly ignoreColor?: boolean;
}

export interface SolveResult {
  readonly solved: boolean;
  readonly par: number | null;
  readonly moves: Move[] | null;
  readonly beams: number;
  readonly nodes: number;
  /** 有合法动作因超过 maxCost 被剪（包括出队状态自身已超价，或后继已 visited 的超价动作） */
  readonly hitCostLimit: boolean;
  /** 因 nodes >= maxNodes 提前收手 */
  readonly hitNodeLimit: boolean;
  /** = hitCostLimit || hitNodeLimit；true 时不能把 solved:false 当"这关无解"用 */
  readonly truncated: boolean;
  /** 本次求解用的尺子：防止上层把 colorblind 的"够得着"当 strict 通关（docs/03 §7） */
  readonly assumed: "strict" | "colorblind";
}

interface QueueNode {
  readonly cost: number;
  /** 入队序号：同价时先到先出，让搜索结果稳定可复现 */
  readonly order: number;
  readonly state: LevelState;
  readonly moves: Move[];
}

function earlier(a: QueueNode, b: QueueNode): boolean {
  return a.cost < b.cost || (a.cost === b.cost && a.order < b.order);
}

/** 按 cost 升序、同价按入队顺序的最小堆 */
class MinQueue {
  private readonly items: QueueNode[] = [];

  get size(): number {
    return this.items.length;
  }

  peek(): QueueNode | null {
    return this.items[0] ?? null;
  }

  push(node: QueueNode): void {
    this.items.push(node);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      const cur = this.items[i];
      const par = this.items[parent];
      if (cur === undefined || par === undefined || !earlier(cur, par)) break;
      this.items[i] = par;
      this.items[parent] = cur;
      i = parent;
    }
  }

  pop(): QueueNode | null {
    const count = this.items.length;
    if (count === 0) return null;
    const top = this.items[0]!;
    const last = this.items.pop()!;
    if (count > 1) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        const cur = this.items[smallest];
        const l = this.items[left];
        const r = this.items[right];
        if (l !== undefined && cur !== undefined && earlier(l, cur)) smallest = left;
        const chosen = this.items[smallest];
        if (r !== undefined && chosen !== undefined && earlier(r, chosen)) smallest = right;
        if (smallest === i) break;
        const a = this.items[i]!;
        const b = this.items[smallest]!;
        this.items[i] = b;
        this.items[smallest] = a;
        i = smallest;
      }
    }
    return top;
  }
}

/**
 * 配置的规范键：只编码"场上摆了什么"，把到达它的步价与路径排除在外。
 * 同一配置无论花多少步走到，后续可达集合与判定都完全一样，
 * 所以 Dijkstra 里更贵的那条路径永远不可能产生更优解，可直接去重。
 */
function canonicalKey(pieces: readonly PlacedPiece[]): string {
  return [...pieces]
    .sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x)
    .map((p) => {
      const pos = `${p.cell.x},${p.cell.y}`;
      switch (p.kind) {
        case "mirror":
          return `mirror@${pos}[${String(p.rotation)}]`;
        case "prism":
          return `prism@${pos}[]`;
        case "slit":
          return `slit@${pos}[${p.passColor}]`;
      }
    })
    .join(";");
}

function cellKey(c: { readonly x: number; readonly y: number }): string {
  return `${c.x},${c.y}`;
}

/**
 * 当前状态下"会被光束查询到"的格子集合（光束格剪枝的依据）。
 *
 * 可证理由：src/core/trace.ts 只在光束踏入某格时才查询该格上的物件；某格未被任何光束经过时，
 * 在它上面摆放或旋转都不改变 trace 结果，所以这类动作可以整体推迟到该格被照亮之后再做；
 * 若始终不亮，直接删掉反而更省步、更省配额。故"存在只作用于被照亮格的最优解"。
 *
 * 按 docs/03 §8 的端点口径：Segment.cells 不含本段起点格与终结格（墙/棱镜/目标），
 * 所以除了 ⋃ beam.segments[*].cells，还必须补上所有 source / target / fixedPieces 的格，
 * 以及当前 state.pieces 的格（安全过近似：已在场物件的格子永远允许操作）。
 */
function litCells(level: Level, state: LevelState, result: ReturnType<typeof trace>): Set<string> {
  const lit = new Set<string>();
  for (const beam of result.beams) {
    for (const seg of beam.segments) {
      for (const c of seg.cells) lit.add(cellKey(c));
    }
  }
  for (const s of level.sources) lit.add(cellKey(s.cell));
  for (const t of level.targets) lit.add(cellKey(t.cell));
  for (const p of level.fixedPieces) lit.add(cellKey(p.cell));
  for (const p of state.pieces) lit.add(cellKey(p.cell));
  return lit;
}

export function solve(level: Level, options?: SolveOptions): SolveResult {
  const maxCost = options?.maxCost ?? Infinity;
  const maxNodes = options?.maxNodes ?? 200_000;
  const ignoreColor = options?.ignoreColor ?? false;

  const queue = new MinQueue();
  const visited = new Set<string>();
  const assumed: SolveResult["assumed"] = ignoreColor ? "colorblind" : "strict";
  let order = 0;
  let nodes = 0;
  let hitCostLimit = false;
  let hitNodeLimit = false;

  const start = createState(level);
  visited.add(canonicalKey(start.pieces));
  queue.push({ cost: 0, order: order++, state: start, moves: [] });

  while (queue.size > 0) {
    if (nodes >= maxNodes) {
      // 队首若已超价，剩下的全是无需 trace 的边界节点，排空后仍是一份完整的有界证明
      if (queue.peek()!.cost > maxCost) {
        while (queue.size > 0) {
          if (queue.pop()!.cost > maxCost) hitCostLimit = true;
        }
        break;
      }
      // 节点上限已到：不能再 trace 新状态，剩下的队列只能放弃
      hitNodeLimit = true;
      break;
    }
    const node = queue.pop()!;
    if (node.cost > maxCost) {
      // 出队状态自身已超价：确实有更贵的路被 maxCost 挡在门外（无需再 trace）
      hitCostLimit = true;
      continue;
    }
    nodes++;

    const result = trace(level, node.state.pieces, { maxBounces: MAX_BOUNCES, ignoreColor });
    // 严格尺子必须经 isSolved（它挡住 colorblind 结果冒充通关）；
    // 无视颜色尺子问的本来就是"光够不够得着"，所以直接读这次 trace 的 solved。
    const stateWithTrace: LevelState = { ...node.state, lastTrace: result };
    const solved = ignoreColor ? result.solved : isSolved(stateWithTrace);
    if (solved) {
      // 边价非负且按 cost 升序出队，首次命中即为最小步价 par；
      // 命中时如实回报过程中是否撞过价上限，节点上限一定未撞。
      return {
        solved: true,
        par: node.cost,
        moves: node.moves,
        beams: result.beams.length,
        nodes,
        hitCostLimit,
        hitNodeLimit: false,
        truncated: hitCostLimit || false,
        assumed,
      };
    }

    const lit = litCells(level, node.state, result);
    for (const move of legalMoves(level, node.state)) {
      // remove 步价为 0，只会把同一配置绕成更长或等长的序列；
      // 而且移除后的配置总能由"不摆它"的更短路径到达，剪掉不影响最小步价。
      if (move.kind === "remove") continue;
      // 光束格剪枝：只展开作用于当前 trace 光照格的 place / rotate
      const cell = move.kind === "place" ? move.piece.cell : move.cell;
      if (!lit.has(cellKey(cell))) continue;
      const nextCost = node.cost + stepCost(move);
      const nextState = applyMove(level, node.state, move);
      const key = canonicalKey(nextState.pieces);
      if (nextCost > maxCost) {
        // 后继已 visited：虽然去重了，这条更贵的路确实被 maxCost 剪掉，也要置位；
        // 否则先入队，等出队时按"出队状态自身已超价"置位（避免提前误报命中解被截断）。
        if (visited.has(key)) {
          hitCostLimit = true;
        } else {
          queue.push({ cost: nextCost, order: order++, state: nextState, moves: node.moves });
        }
        continue;
      }
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({ cost: nextCost, order: order++, state: nextState, moves: [...node.moves, move] });
    }
  }

  return {
    solved: false,
    par: null,
    moves: null,
    beams: 0,
    nodes,
    hitCostLimit,
    hitNodeLimit,
    truncated: hitCostLimit || hitNodeLimit,
    assumed,
  };
}
