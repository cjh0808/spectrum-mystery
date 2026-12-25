/**
 * 关卡生成器（Node 侧）：「随机游走 + 反证 par」。
 *
 * 不用"随机撒片子再求 par"（命中率太低）：先用确定性 PRNG 走出一条合法光路，
 * 把靶放在光路上，再用成本有界求解器证明没有更便宜的解，最后过 scoreLevel 的硬闸。
 * 于是 par 是被证过的真值，而不是手填的估计。
 */

import {
  DIR_VECTOR,
  MAX_GRID,
  RULESET_VERSION,
  orientOf,
  reflect,
  trace,
  type Budget,
  type Cell,
  type Dir,
  type GridSize,
  type Level,
  type LightSource,
  type MirrorPiece,
  type Rotation,
  type Target,
} from "../../src/core/index.ts";
import { scoreLevel, type LevelScore } from "./score.ts";
import { solve } from "./solver.ts";

export interface GenSpec {
  readonly chapter: number;
  readonly grid: { readonly w: number; readonly h: number };
  readonly budget: Budget;
  readonly maxPieces: number;
  readonly targetCount?: number;
  readonly wallDensity?: number;
  readonly seed: number;
}

export interface Candidate {
  readonly level: Level;
  readonly score: LevelScore;
}

const MAX_ATTEMPTS = 200;
const MIRROR_PROB = 0.55;
const EARLY_STOP_PROB = 0.08;
/** 超出这个步价就当不可解 reject（与 scoreLevel 口径一致） */
const MAX_PAR = 20;

/** 10 行确定性 PRNG（mulberry32），禁用 Math.random */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cellKey = (c: Cell): string => `${c.x},${c.y}`;
const visitKey = (c: Cell, dir: Dir): string => `${c.x},${c.y},${dir}`;

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

/** 从四条边随机取一格，方向朝内；v1 只用红光 */
function randomSource(rng: () => number, grid: GridSize): LightSource {
  const side = Math.floor(rng() * 4);
  let cell: Cell;
  let dir: Dir;
  switch (side) {
    case 0: // 西边朝东
      cell = { x: 0, y: Math.floor(rng() * grid.h) };
      dir = 0;
      break;
    case 1: // 东边朝西
      cell = { x: grid.w - 1, y: Math.floor(rng() * grid.h) };
      dir = 2;
      break;
    case 2: // 北边朝南
      cell = { x: Math.floor(rng() * grid.w), y: 0 };
      dir = 1;
      break;
    default: // 南边朝北
      cell = { x: Math.floor(rng() * grid.w), y: grid.h - 1 };
      dir = 3;
      break;
  }
  return { cell, dir, color: "red" };
}

/** 随机挑一个能真正转向的镜面档位（平/竖镜与光束平行时穿过，不算转向） */
function pickTurningRotation(rng: () => number, dir: Dir): Rotation {
  const choices: Rotation[] = [];
  for (const r of [0, 1, 2, 3] as const) {
    if (reflect(dir, orientOf(r)) !== dir) choices.push(r);
  }
  return pick(rng, choices);
}

interface Walk {
  readonly source: LightSource;
  readonly path: readonly { readonly cell: Cell; readonly dir: Dir }[];
  readonly pieces: readonly MirrorPiece[];
}

/** 走一条合法光路：撞出界/环/已有物件即止，沿途按概率摆可转向的镜子 */
function randomWalk(rng: () => number, spec: GenSpec, maxPieces: number): Walk | null {
  const { w, h } = spec.grid;
  const source = randomSource(rng, spec.grid);
  const path: { cell: Cell; dir: Dir }[] = [];
  const pieces: MirrorPiece[] = [];
  const mirrorCells = new Set<string>();
  const visited = new Set<string>([visitKey(source.cell, source.dir)]);
  let pos: Cell = source.cell;
  let dir: Dir = source.dir;

  for (let step = 0; step <= w * h * 4; step++) {
    const [dx, dy] = DIR_VECTOR[dir];
    const next: Cell = { x: pos.x + dx, y: pos.y + dy };
    if (next.x < 0 || next.y < 0 || next.x >= w || next.y >= h) break;
    const nk = cellKey(next);
    if (mirrorCells.has(nk) || visited.has(visitKey(next, dir))) break;

    visited.add(visitKey(next, dir));
    path.push({ cell: next, dir });
    pos = next;

    if (
      pieces.length < maxPieces &&
      nk !== cellKey(source.cell) &&
      rng() < MIRROR_PROB
    ) {
      const rotation = pickTurningRotation(rng, dir);
      const newDir = reflect(dir, orientOf(rotation));
      if (newDir === null || newDir === dir) break;
      pieces.push({ kind: "mirror", cell: next, rotation });
      mirrorCells.add(nk);
      visited.add(visitKey(next, newDir));
      dir = newDir;
    }

    if (path.length >= 3 && rng() < EARLY_STOP_PROB) break;
  }

  return path.length >= 3 && pieces.length > 0 ? { source, path, pieces } : null;
}

function randomWalls(
  rng: () => number,
  spec: GenSpec,
  path: readonly { readonly cell: Cell; readonly dir: Dir }[],
  source: LightSource,
  target: Target,
  pieces: readonly MirrorPiece[],
): Cell[] {
  const density = spec.wallDensity ?? 0;
  if (density <= 0) return [];
  const onPath = new Set(path.map((p) => cellKey(p.cell)));
  const reserved = new Set([...onPath, cellKey(source.cell), cellKey(target.cell), ...pieces.map((p) => cellKey(p.cell))]);
  const walls: Cell[] = [];
  for (let y = 0; y < spec.grid.h; y++) {
    for (let x = 0; x < spec.grid.w; x++) {
      const cell = { x, y };
      if (reserved.has(cellKey(cell))) continue;
      if (rng() < density) walls.push(cell);
    }
  }
  return walls;
}

function passesHardGate(score: LevelScore): boolean {
  return (
    !score.truncated &&
    score.solvable &&
    score.par !== null &&
    score.par >= 1 &&
    !score.colorShortcut &&
    score.reasons.length === 0
  );
}

/** 布局指纹：同布局不同种子/序号必须判为同一关（去重靠它，不靠 id） */
function layoutKey(level: Level): string {
  const cell = (c: Cell): string => `${String(c.x)},${String(c.y)}`;
  const cells = (list: readonly Cell[]): string[] => list.map(cell).sort();
  return JSON.stringify({
    grid: level.grid,
    walls: cells(level.walls),
    sources: level.sources.map((s) => `${cell(s.cell)}|${String(s.dir)}|${s.color}`).sort(),
    targets: level.targets.map((t) => `${cell(t.cell)}|${t.color}`).sort(),
    fixed: level.fixedPieces
      .map((p) => {
        if (p.kind === "mirror") return `${cell(p.cell)}|mirror|${String(p.rotation)}`;
        if (p.kind === "slit") return `${cell(p.cell)}|slit|${p.passColor}`;
        return `${cell(p.cell)}|prism`;
      })
      .sort(),
    budget: level.budget,
  });
}

/** 构造 + 反证 par + 打分，返回带分数的候选（失败返回 null） */
function buildCandidate(spec: GenSpec): Candidate | null {
  const targetCount = spec.targetCount ?? 1;
  if (targetCount !== 1) throw new Error(`v1 只支持 1 个目标，收到 ${String(targetCount)}`);
  if (spec.grid.w > MAX_GRID || spec.grid.h > MAX_GRID || spec.grid.w < 2 || spec.grid.h < 2) {
    throw new Error(`网格必须在 2..${String(MAX_GRID)} 内`);
  }
  const maxPieces = Math.max(0, Math.min(spec.maxPieces, spec.budget.mirrors));
  if (maxPieces === 0) return null;

  const rng = mulberry32(spec.seed);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const walk = randomWalk(rng, spec, maxPieces);
    if (walk === null) continue;

    // 目标从 path 下标 ≥ 2、无摆件、非光源的格子里随机挑；v1 全红光
    const candidates = walk.path
      .map((entry, index) => ({ entry, index }))
      .filter(
        ({ entry, index }) =>
          index >= 2 &&
          !walk.pieces.some((p) => cellKey(p.cell) === cellKey(entry.cell)) &&
          cellKey(entry.cell) !== cellKey(walk.source.cell),
      );
    if (candidates.length === 0) continue;
    const target: Target = { cell: pick(rng, candidates).entry.cell, color: "red" };

    const walls = randomWalls(rng, spec, walk.path, walk.source, target, walk.pieces);
    const draft: Level = {
      id: `gen-c${String(spec.chapter)}-${String(spec.seed)}-${String(attempt)}`,
      chapter: spec.chapter,
      title: `光谱迷踪 · 生成关 ${String(spec.seed)}`,
      rulesetVersion: RULESET_VERSION,
      grid: spec.grid,
      walls,
      sources: [walk.source],
      targets: [target],
      fixedPieces: [],
      budget: spec.budget,
      par: 0,
      solution: [],
    };

    // 构造代价 = Σ(1 摆 + rotation 次转)，先核一遍构造光路与 trace 同口径
    const knownCost = walk.pieces.reduce((sum, p) => sum + 1 + p.rotation, 0);
    if (knownCost > MAX_PAR) continue;
    const constructed = trace(draft, walk.pieces);
    if (!constructed.hits[0]?.matched) continue;

    // 反证 par：在 knownCost 上界内搜索，命中即真 par，且已知存在 ≤ knownCost 的解
    const r = solve(draft, { maxCost: knownCost });
    if (!r.solved || r.hitNodeLimit || r.par === null || r.moves === null) continue;
    if (r.par === 0 || r.par > knownCost) continue;

    const level: Level = { ...draft, par: r.par, solution: r.moves };
    const score = scoreLevel(level);
    if (passesHardGate(score)) return { level, score };
  }
  return null;
}

export function generateLevel(spec: GenSpec): Level | null {
  return buildCandidate(spec)?.level ?? null;
}

/**
 * 批量产出通过硬闸的候选，按 par 降序、同 par 摆件多者在前。
 * （`steps` 恒等于 `par`——par 的定义就是最少总步价——所以它不能当第二键。）
 * 注意：凑不满 `count` 时返回**较短的数组**（不静默凑数），调用方必须校验 `length`。
 */
export function generateBatch(spec: GenSpec, count: number, opts: { maxSeedTries?: number } = {}): Candidate[] {
  if (count <= 0) return [];
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const seedTries = opts.maxSeedTries ?? Math.max(count * 40, 200);
  for (let i = 0; i < seedTries && out.length < count; i++) {
    const seed = (spec.seed + Math.imul(i + 1, 0x9e3779b1)) >>> 0;
    const candidate = buildCandidate({ ...spec, seed });
    if (candidate === null) continue;
    const key = layoutKey(candidate.level);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  out.sort(
    (a, b) =>
      (b.score.par ?? 0) - (a.score.par ?? 0) || b.score.pieces - a.score.pieces,
  );
  return out;
}
