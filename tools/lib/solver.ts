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
  readonly truncated: boolean;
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

export function solve(level: Level, options?: SolveOptions): SolveResult {
  const maxCost = options?.maxCost ?? Infinity;
  const maxNodes = options?.maxNodes ?? 200_000;
  const ignoreColor = options?.ignoreColor ?? false;

  const queue = new MinQueue();
  const visited = new Set<string>();
  let order = 0;
  let nodes = 0;
  let hitLimit = false;

  const start = createState(level);
  visited.add(canonicalKey(start.pieces));
  queue.push({ cost: 0, order: order++, state: start, moves: [] });

  while (queue.size > 0) {
    if (nodes >= maxNodes) {
      // 节点上限已到：不能再 trace 新状态，剩下的队列只能放弃
      hitLimit = true;
      break;
    }
    const node = queue.pop()!;
    nodes++;

    const result = trace(level, node.state.pieces, { maxBounces: MAX_BOUNCES, ignoreColor });
    // 严格尺子必须经 isSolved（它挡住 colorblind 结果冒充通关）；
    // 无视颜色尺子问的本来就是"光够不够得着"，所以直接读这次 trace 的 solved。
    const stateWithTrace: LevelState = { ...node.state, lastTrace: result };
    const solved = ignoreColor ? result.solved : isSolved(stateWithTrace);
    if (solved) {
      // 边价非负且按 cost 升序出队，首次命中即为最小步价 par；
      // 此时即便剪过更贵的分支，也不影响最优性，故不算提前收手。
      return {
        solved: true,
        par: node.cost,
        moves: node.moves,
        beams: result.beams.length,
        nodes,
        truncated: false,
      };
    }

    if (node.cost > maxCost) {
      hitLimit = true;
      continue;
    }

    for (const move of legalMoves(level, node.state)) {
      // remove 步价为 0，只会把同一配置绕成更长或等长的序列；
      // 而且移除后的配置总能由"不摆它"的更短路径到达，剪掉不影响最小步价。
      if (move.kind === "remove") continue;
      const nextCost = node.cost + stepCost(move);
      if (nextCost > maxCost) {
        hitLimit = true;
        continue;
      }
      const nextState = applyMove(level, node.state, move);
      const key = canonicalKey(nextState.pieces);
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({ cost: nextCost, order: order++, state: nextState, moves: [...node.moves, move] });
    }
  }

  return { solved: false, par: null, moves: null, beams: 0, nodes, truncated: hitLimit };
}
