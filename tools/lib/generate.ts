/**
 * 关卡生成器（Node 侧）：「随机游走 + 反证 par」。
 *
 * 不用"随机撒片子再求 par"（命中率太低）：先用确定性 PRNG 走出一条合法光路，
 * 把靶放在**光束终止格**上，再用成本有界求解器证明没有更便宜的解，最后过硬闸。
 * 于是 par 是被证过的真值，而不是手填的估计。
 *
 * v2（2026-12-25）扩展：棱镜（白→RGB 分叉）、狭缝（按色放行）、多目标、彩色目标、
 * par/摆件区间约束、`requireColorGate`（忽略颜色必须不可解）。v1 的调用方式完全不变。
 */

import {
  DIR_VECTOR,
  MAX_GRID,
  RULESET_VERSION,
  mixColors,
  orientOf,
  reflect,
  trace,
  type Budget,
  type Cell,
  type Color,
  type Dir,
  type GridSize,
  type Level,
  type LightSource,
  type PlacedPiece,
  type PrimaryColor,
  type Rotation,
  type Target,
  type TraceResult,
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

  /** 光源颜色池，默认 ["red"]；["white"] 用来出"进棱镜才分色"的关 */
  readonly sourceColors?: readonly Color[];
  /** par 允许区间，默认 [1, 20] */
  readonly parRange?: readonly [number, number];
  /** 摆件个数允许区间，默认 [1, maxPieces] */
  readonly pieceRange?: readonly [number, number];
  /** 构造时最多允许摆几个棱镜（受 budget.prisms 限制），默认 0 */
  readonly allowPrisms?: number;
  /** 构造时最多允许摆几个狭缝（受 budget.slits 限制），默认 0 */
  readonly allowSlits?: number;
  /** 目标颜色优先取「光源色之外」（逼玩家真的用棱镜），默认 false */
  readonly preferExtraColors?: boolean;
  /** 多目标时必须颜色互不相同，默认 false */
  readonly distinctTargetColors?: boolean;
  /** 硬闸：忽略颜色规则必须**证明**不可解（颜色规则承重），默认 false */
  readonly requireColorGate?: boolean;
  /** 造几个"两束光汇到同一格"的混色靶（色叠加暗规则），默认 0；>0 时 targetCount 必须为 1 */
  readonly mixingTargets?: number;
  /** 混色靶希望的颜色（按优先级试；空 = 随便黄/洋红/青） */
  readonly mixingColors?: readonly Color[];
  /**
   * 给定装置关：把游走摆出的第一片棱镜改成**预置物**（占格、玩家不能摆也不能转），
   * 玩家只负责用镜面把分出来的侧束并回靶上。用于"第 1 章末演示分色"（docs/04）。
   */
  readonly fixedFirstPrism?: boolean;
  /**
   * 长链模式：不许提前收手、把摆镜概率拉高，逼游走走出 6 步以上的绕路。
   * 用于第 4/5 章的收官关（同预算下加长光路，而不是单纯加件数）。
   */
  readonly longPath?: boolean;
}

export interface Candidate {
  readonly level: Level;
  readonly score: LevelScore;
}

const MAX_ATTEMPTS = 80;
/** 长链模式的尝试次数：每次游走更长、反证更贵，次数要收（否则单关几分钟） */
const LONG_MAX_ATTEMPTS = 40;
const MIRROR_PROB = 0.55;
/** 长链模式下的摆镜概率：几乎遇到的岔格都摆，逼出多段绕行 */
const LONG_MIRROR_PROB = 0.85;
const PRISM_PROB = 0.18;
const SLIT_PROB = 0.18;
const EARLY_STOP_PROB = 0.08;
/** 超出这个步价就当不可解 reject */
const MAX_PAR = 20;

/** 把 dir 转到 newDir 的镜面 rotation（找不到返回 null：同轴/反向都转不出来） */
function rotationFor(dir: Dir, newDir: Dir): Rotation | null {
  for (const r of [0, 1, 2, 3] as const) {
    if (reflect(dir, orientOf(r)) === newDir) return r;
  }
  return null;
}

const cellKey = (c: Cell): string => `${c.x},${c.y}`;
const visitKey = (c: Cell, dir: Dir): string => `${c.x},${c.y},${dir}`;
const isPrimary = (c: Color): c is PrimaryColor => c === "red" || c === "green" || c === "blue";
/** 狭缝初始放行红，换色走 rotate：红=0 转、绿=1 转、蓝=2 转 */
const slitRotations = (pass: PrimaryColor): number => (pass === "red" ? 0 : pass === "green" ? 1 : 2);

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

function pick<T>(rng: () => number, items: readonly T[]): T {
  const item = items[Math.floor(rng() * items.length)];
  if (item === undefined) throw new Error("pick() 收到空数组");
  return item;
}

/** 从四条边随机取一格，方向朝内 */
function randomSource(rng: () => number, grid: GridSize, color: Color): LightSource {
  const side = Math.floor(rng() * 4);
  switch (side) {
    case 0:
      return { cell: { x: 0, y: Math.floor(rng() * grid.h) }, dir: 0, color };
    case 1:
      return { cell: { x: grid.w - 1, y: Math.floor(rng() * grid.h) }, dir: 2, color };
    case 2:
      return { cell: { x: Math.floor(rng() * grid.w), y: 0 }, dir: 1, color };
    default:
      return { cell: { x: Math.floor(rng() * grid.w), y: grid.h - 1 }, dir: 3, color };
  }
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
  readonly path: readonly Cell[];
  readonly pieces: readonly PlacedPiece[];
}

type PlacedMirror = Extract<PlacedPiece, { kind: "mirror" }>;
type PlacedPrism = Extract<PlacedPiece, { kind: "prism" }>;
type PlacedSlit = Extract<PlacedPiece, { kind: "slit" }>;

/** 走一条合法光路：撞出界/环/已有物件即止，沿途按概率摆可转向的镜子 / 棱镜 / 狭缝 */
function randomWalk(rng: () => number, spec: GenSpec, maxPieces: number): Walk | null {
  const { w, h } = spec.grid;
  const sourceColors = spec.sourceColors ?? ["red"];
  const source = randomSource(rng, spec.grid, pick(rng, sourceColors));
  // 给定装置关要多造一片"给玩家看的"棱镜，所以游走额度比玩家预算多 1
  const prismAllowance = spec.budget.prisms + (spec.fixedFirstPrism === true ? 1 : 0);
  const allowPrisms = Math.min(spec.allowPrisms ?? 0, prismAllowance);
  const allowSlits = Math.min(spec.allowSlits ?? 0, spec.budget.slits);

  const path: Cell[] = [];
  const pieces: PlacedPiece[] = [];
  const occupied = new Set<string>();
  const visited = new Set<string>([visitKey(source.cell, source.dir)]);
  let pos: Cell = source.cell;
  let dir: Dir = source.dir;
  let color: Color = source.color;
  let prisms = 0;
  let slits = 0;

  for (let step = 0; step <= w * h * 4; step++) {
    const [dx, dy] = DIR_VECTOR[dir];
    const next: Cell = { x: pos.x + dx, y: pos.y + dy };
    if (next.x < 0 || next.y < 0 || next.x >= w || next.y >= h) break;
    const nk = cellKey(next);
    if (occupied.has(nk) || visited.has(visitKey(next, dir))) break;

    visited.add(visitKey(next, dir));
    path.push(next);
    pos = next;

    if (pieces.length >= maxPieces || nk === cellKey(source.cell)) continue;

    const roll = rng();
    const canPrism = prisms < allowPrisms && roll < PRISM_PROB;
    const canSlit = !canPrism && slits < allowSlits && isPrimary(color) && roll < PRISM_PROB + SLIT_PROB;

    if (canSlit && isPrimary(color)) {
      const slit: PlacedSlit = { kind: "slit", cell: next, passColor: color };
      pieces.push(slit);
      occupied.add(nk);
      slits++;
      continue;
    }

    if (canPrism) {
      const prism: PlacedPrism = { kind: "prism", cell: next };
      pieces.push(prism);
      occupied.add(nk);
      prisms++;
      // 棱镜不吃 rotation：红直行，绿/蓝两束从侧向射出（靶可以落在侧束端点）
      color = "red";
      continue;
    }

    if (roll < (spec.longPath === true ? LONG_MIRROR_PROB : MIRROR_PROB) && pieces.length < maxPieces) {
      const rotation = pickTurningRotation(rng, dir);
      const newDir = reflect(dir, orientOf(rotation));
      if (newDir === null || newDir === dir) break;
      const mirror: PlacedMirror = { kind: "mirror", cell: next, rotation };
      pieces.push(mirror);
      occupied.add(nk);
      visited.add(visitKey(next, newDir));
      dir = newDir;
    }

    if (spec.longPath !== true && path.length >= 3 && rng() < EARLY_STOP_PROB) break;
  }

  return path.length >= 3 && pieces.length > 0 ? { source, path, pieces } : null;
}

function randomWalls(
  rng: () => number,
  spec: GenSpec,
  path: readonly Cell[],
  source: LightSource,
  targets: readonly Target[],
  pieces: readonly PlacedPiece[],
): Cell[] {
  const density = spec.wallDensity ?? 0;
  if (density <= 0) return [];
  const reserved = new Set<string>([
    ...path.map(cellKey),
    cellKey(source.cell),
    ...targets.map((t) => cellKey(t.cell)),
    ...pieces.map((p) => cellKey(p.cell)),
  ]);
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

/** 摆件总步价：摆 1 + 转 rotation（镜面按 rotation、狭缝按换色次数、棱镜 0） */
function pieceCost(piece: PlacedPiece): number {
  switch (piece.kind) {
    case "mirror":
      return 1 + piece.rotation;
    case "slit":
      return 1 + slitRotations(piece.passColor);
    case "prism":
      return 1;
  }
}

/**
 * 光束终止格：光束在墙/出界/目标处终止时，最后一个"格"就是靶的最佳落点
 * （靶吸光，放终点不会改下游）。进棱镜的束不算终止（后面还有三束子光），要跳过。
 */
function targetLoci(res: TraceResult, level: Level, occupied: ReadonlySet<string>): { cell: Cell; color: Color }[] {
  const loci: { cell: Cell; color: Color }[] = [];
  for (const beam of res.beams) {
    if (beam.endReason === "prism" || beam.endReason === "loop" || beam.endReason === "beam-cap" || beam.endReason === "slit") continue;
    const last = beam.segments[beam.segments.length - 1];
    if (last === undefined) continue;
    const cell = last?.cells[last.cells.length - 1];
    if (cell === undefined) continue;
    const key = cellKey(cell);
    if (occupied.has(key)) continue;
    if (cell.x < 0 || cell.y < 0 || cell.x >= level.grid.w || cell.y >= level.grid.h) continue;
    if (loci.some((l) => cellKey(l.cell) === key)) continue;
    loci.push({ cell, color: beam.color });
  }
  return loci;
}

function chooseTargets(
  rng: () => number,
  loci: readonly { cell: Cell; color: Color }[],
  spec: GenSpec,
  count: number,
): Target[] | null {
  const sourceColors = spec.sourceColors ?? ["red"];
  const prefer = spec.preferExtraColors === true;
  const pool = loci.filter((l) => (prefer ? !sourceColors.includes(l.color) : true));
  if (pool.length < count) return null;
  const targets: Target[] = [];
  const usedColors = new Set<Color>();
  const shuffled = [...pool].sort(() => rng() - 0.5);
  for (const locus of shuffled) {
    if (targets.length >= count) break;
    if (targets.some((t) => cellKey(t.cell) === cellKey(locus.cell))) continue;
    if (spec.distinctTargetColors === true && usedColors.has(locus.color)) continue;
    targets.push({ cell: locus.cell, color: locus.color });
    usedColors.add(locus.color);
  }
  return targets.length === count ? targets : null;
}

interface Route {
  readonly pieces: PlacedMirror[];
  readonly cells: Cell[];
}

/**
 * 从 `start`（含起点格与朝向）随机 DFS 走到 `goal` 的**前一步**：沿途在岔格摆转向镜。
 * 只允许左/右转（镜面转不出反向），避开 `blocked`，不做回头路。
 * 失败返回 null（这条子束引不到目标格）。
 */
function routeTo(
  rng: () => number,
  grid: GridSize,
  start: Cell,
  startDir: Dir,
  goal: Cell,
  blocked: ReadonlySet<string>,
  maxMirrors: number,
): Route | null {
  const visited = new Set<string>([visitKey(start, startDir)]);
  const pieces: PlacedMirror[] = [];
  const cells: Cell[] = [start];
  const dfs = (cell: Cell, dir: Dir, depth: number): boolean => {
    if (depth > maxMirrors * 8) return false;
    const [dx, dy] = DIR_VECTOR[dir];
    const next: Cell = { x: cell.x + dx, y: cell.y + dy };
    if (next.x < 0 || next.y < 0 || next.x >= grid.w || next.y >= grid.h) return false;
    if (next.x === goal.x && next.y === goal.y) {
      cells.push(next);
      return true;
    }
    const k = cellKey(next);
    if (blocked.has(k) || visited.has(visitKey(next, dir))) return false;
    visited.add(visitKey(next, dir));

    // 先试转向（更短的路），左右随机排序
    if (pieces.length < maxMirrors) {
      const left: Dir = ((dir + 3) % 4) as Dir;
      const right: Dir = ((dir + 1) % 4) as Dir;
      const options = rng() < 0.5 ? [left, right] : [right, left];
      for (const nd of options) {
        const r = rotationFor(dir, nd);
        if (r === null) continue;
        pieces.push({ kind: "mirror", cell: next, rotation: r });
        cells.push(next);
        if (dfs(next, nd, depth + 1)) return true;
        pieces.pop();
        cells.pop();
      }
    }
    // 再试直行
    cells.push(next);
    if (dfs(next, dir, depth + 1)) return true;
    cells.pop();
    return false;
  };
  return dfs(start, startDir, 0) ? { pieces, cells } : null;
}

/**
 * 混色靶构造：白光进棱镜 → 红束直行、另一条侧束（绿左/蓝右）被镜子引回红束路径上的同一格。
 * 靶放在汇聚格，颜色 = mixColors([红, 侧束色])。构造失败返回 null，不影响普通单链生成。
 */
function tryMixing(
  rng: () => number,
  spec: GenSpec,
  walk: Walk,
): { pieces: PlacedPiece[]; targets: Target[]; path: Cell[] } | null {
  if (walk.source.color !== "white") return null;
  const prism = walk.pieces.find((p): p is PlacedPrism => p.kind === "prism");
  if (prism === undefined) return null;
  const prismIdx = walk.path.findIndex((c) => cellKey(c) === cellKey(prism.cell));
  if (prismIdx < 1) return null;
  const prev = walk.path[prismIdx - 1]!;
  const inDir = ([0, 1, 2, 3] as const).find((d) => {
    const [dx, dy] = DIR_VECTOR[d];
    return prev.x + dx === prism.cell.x && prev.y + dy === prism.cell.y;
  });
  if (inDir === undefined) return null;

  // 红束的直行路径（棱镜之后），靶只能落在这些格上
  const [rdx, rdy] = DIR_VECTOR[inDir];
  const redLine: Cell[] = [];
  for (let step = 1; step <= Math.max(spec.grid.w, spec.grid.h); step++) {
    const c = { x: prism.cell.x + rdx * step, y: prism.cell.y + rdy * step };
    if (c.x < 0 || c.y < 0 || c.x >= spec.grid.w || c.y >= spec.grid.h) break;
    redLine.push(c);
  }
  if (redLine.length < 2) return null;

  const pieces = new Set<string>([...walk.pieces.map((p) => cellKey(p.cell)), cellKey(walk.source.cell)]);
  const walkMirrors = walk.pieces.filter((p) => p.kind === "mirror").length;
  const maxRouteMirrors = Math.min(3, spec.budget.mirrors - walkMirrors);
  if (maxRouteMirrors < 1) return null;

  // 侧束：绿（左转）/ 蓝（右转）
  const sideOptions: { dir: Dir; color: PrimaryColor }[] = [
    { dir: ((inDir + 3) % 4) as Dir, color: "green" },
    { dir: ((inDir + 1) % 4) as Dir, color: "blue" },
  ];
  // 只收请求的颜色（黄 = 红+绿，洋红 = 红+蓝；青 = 绿+蓝 不在此法内）。
  // 静默换色绝不允许：请求了黄就不许交洋红，造不出就 return null 让生产脚本换种子/报缺口。
  const wanted = spec.mixingColors ?? [];
  const okSides = sideOptions.filter((s) => {
    const c = mixColors(["red", s.color]);
    return c !== null && (wanted.length === 0 || wanted.includes(c));
  });
  if (okSides.length === 0) return null;

  for (const side of okSides) {
    for (let j = redLine.length - 1; j >= 1; j -= 1) {
      const goal = redLine[j]!;
      if (pieces.has(cellKey(goal))) continue;
      // 红束在到达 goal 之前经过的格不能摆任何东西（否则红束被截/改向）；
      // goal 之后的格无所谓——光已经被靶吸收。
      const redBlocked = new Set<string>([...pieces, ...redLine.slice(0, j).map(cellKey)]);
      const route = routeTo(rng, spec.grid, prism.cell, side.dir, goal, redBlocked, maxRouteMirrors);
      if (route === null) continue;
      const merged = [...walk.pieces, ...route.pieces];
      const color = mixColors(["red", side.color]);
      if (color === null) return null;
      if (wanted.length > 0 && !wanted.includes(color)) return null;
      const level = {
        ...emptyDraft(spec),
        walls: [],
        sources: [walk.source],
        targets: [{ cell: goal, color }] as Target[],
      };
      if (!trace(level, merged).solved) continue;
      return {
        pieces: merged,
        targets: [{ cell: goal, color }],
        path: [...walk.path, ...route.cells],
      };
    }
  }
  return null;
}

/** 供 tryMixing 拼临时 Level 用（真正的 walls/targets 由调用方覆盖） */
function emptyDraft(spec: GenSpec): Level {
  return {
    id: `mix-${String(spec.seed)}`,
    chapter: spec.chapter,
    title: "mix",
    rulesetVersion: RULESET_VERSION,
    grid: spec.grid,
    walls: [],
    sources: [],
    targets: [],
    fixedPieces: [],
    budget: spec.budget,
    par: 0,
    solution: [],
  };
}

function passesHardGate(score: LevelScore, spec: GenSpec, level: Level): boolean {
  const [parMin, parMax] = spec.parRange ?? [1, MAX_PAR];
  const [pieceMin, pieceMax] = spec.pieceRange ?? [1, spec.maxPieces];
  // 摆件数数"解里摆了几个"，不数构造时的游走件数——求解器可能用更少的件更便宜地解开
  const pieceCount = level.solution.filter((m) => m.kind === "place").length;
  if (!score.solvable || score.par === null) return false;
  if (score.par < parMin || score.par > parMax) return false;
  if (pieceCount < pieceMin || pieceCount > pieceMax) return false;
  if (score.truncated || score.colorShortcut) return false;
  // 颜色规则承重闸（`requireColorGate`）：显式开启才执行——它是最贵的一把尺子，
  // 而第 2~3 章生产脚本会先批量生成、再按 `score.colorRequired` 筛，不必在生成期逐关证明。
  // 外部复核实测：白光+棱镜关里 29%~71% 存在同价色盲解，生产脚本**必须**开这道闸或按分筛选。
  if (spec.requireColorGate === true && (score.blindSolved || score.colorTie)) return false;
  if (score.reasons.length > 0) return false;
  return true;
}

/** 构造 + 反证 par + 打分，返回带分数的候选（失败返回 null） */
function buildCandidate(spec: GenSpec): Candidate | null {
  const targetCount = spec.targetCount ?? 1;
  if (targetCount < 1 || targetCount > 3) throw new Error(`v2 只支持 1~3 个目标，收到 ${String(targetCount)}`);
  if (spec.grid.w > MAX_GRID || spec.grid.h > MAX_GRID || spec.grid.w < 2 || spec.grid.h < 2) {
    throw new Error(`网格必须在 2..${String(MAX_GRID)} 内`);
  }
  const maxPieces = Math.max(0, Math.min(spec.maxPieces, spec.budget.mirrors + spec.budget.prisms + spec.budget.slits));
  if (maxPieces === 0) return null;

  const rng = mulberry32(spec.seed);
  // 单关总节点预算：个别种子会让"反证 par"的搜索炸到十几秒，宁可放弃这个种子换下一个
  let spentNodes = 0;
  const attempts = spec.longPath === true ? LONG_MAX_ATTEMPTS : MAX_ATTEMPTS;
  for (let attempt = 0; attempt < attempts; attempt++) {
    // 长链关的节点预算按"够证一次 6~8 步解"给，超了就换种子
    if (spentNodes > (spec.longPath === true ? 60_000 : 120_000)) return null;
    const walk = randomWalk(rng, spec, maxPieces);
    if (walk === null) continue;

    const draft: Level = {
      id: `gen-c${String(spec.chapter)}-${String(spec.seed)}-${String(attempt)}`,
      chapter: spec.chapter,
      title: `光谱迷踪 · 生成关 ${String(spec.seed)}`,
      rulesetVersion: RULESET_VERSION,
      grid: spec.grid,
      walls: [],
      sources: [walk.source],
      targets: [],
      fixedPieces: [],
      budget: spec.budget,
      par: 0,
      solution: [],
    };

    const mixing = (spec.mixingTargets ?? 0) > 0 ? tryMixing(rng, spec, walk) : null;
    // 要求混色靶的关不许回退到普通单链（否则产出的是普通靶，调用方会被骗）
    if ((spec.mixingTargets ?? 0) > 0 && mixing === null) continue;
    let targets: Target[] | null;
    let pieces: readonly PlacedPiece[] = walk.pieces;
    let reserved: readonly Cell[] = walk.path;
    if (mixing !== null) {
      targets = mixing.targets;
      pieces = mixing.pieces;
      reserved = mixing.path;
    } else {
      // 先追一遍无靶布局，拿"光束终止格"当候选靶位
      const bare = trace(draft, walk.pieces);
      const occupied = new Set<string>([...walk.pieces.map((p) => cellKey(p.cell)), cellKey(walk.source.cell)]);
      const loci = targetLoci(bare, draft, occupied);
      targets = chooseTargets(rng, loci, spec, targetCount);
      if (targets === null) continue;
    }

    // 给定装置关：把摆出来的第一片棱镜交给关卡（fixedPieces），玩家手里只剩镜面
    let fixedPieces: readonly PlacedPiece[] = [];
    let playerPieces: readonly PlacedPiece[] = pieces;
    if (spec.fixedFirstPrism === true) {
      const prismIdx = pieces.findIndex((p) => p.kind === "prism");
      if (prismIdx < 0) continue;
      fixedPieces = [pieces[prismIdx]!];
      playerPieces = pieces.filter((_, i) => i !== prismIdx);
    }

    let walls = randomWalls(rng, spec, reserved, walk.source, targets, playerPieces);
    const withTargets: Level = { ...draft, walls, targets, fixedPieces };

    const knownCost = playerPieces.reduce((sum, p) => sum + pieceCost(p), 0);
    if (knownCost > MAX_PAR) continue;
    // 混色关的件数还得过预算（构造侧束会多摆镜子）
    const byKind = { mirror: 0, prism: 0, slit: 0 };
    for (const p of playerPieces) byKind[p.kind] += 1;
    if (byKind.mirror > spec.budget.mirrors || byKind.prism > spec.budget.prisms || byKind.slit > spec.budget.slits) {
      continue;
    }
    const constructed = trace(withTargets, playerPieces);
    if (!constructed.solved) continue;

    const level0: Level = { ...withTargets, walls };
    if (!trace(level0, playerPieces).solved) continue;

    // 反证 par：在 knownCost 上界内搜索，命中即真 par，且已知存在 ≤ knownCost 的解
    const r = solve(level0, { maxCost: knownCost, maxNodes: spec.longPath === true ? 45_000 : 40_000 });
    spentNodes += r.nodes;
    if (!r.solved || r.hitNodeLimit || r.par === null || r.moves === null) continue;
    if (r.par === 0 || r.par > knownCost) continue;

    const level: Level = { ...level0, par: r.par, solution: r.moves };
    // 便宜闸先过：摆件区间不符的候选不必再跑两把尺子
    const pieceCount = level.solution.filter((m) => m.kind === "place").length;
    const [pieceMin, pieceMax] = spec.pieceRange ?? [1, spec.maxPieces];
    if (pieceCount < pieceMin || pieceCount > pieceMax) continue;
    // 复用这次严格解：scoreLevel 不再重复跑一遍 Dijkstra（par=5 的关一次要 3 万+ 节点）
    // 色盲尺子只在开了颜色闸时才跑，且收紧到 8k 节点：证不出"颜色承重"就当没证完拒收
    const score = scoreLevel(level, {
      maxCost: knownCost,
      strict: r,
      blindMaxNodes: 8_000,
      blind: spec.requireColorGate === true,
    });
    if (spec.requireColorGate === true) spentNodes += 8_000;
    if (passesHardGate(score, spec, level)) return { level, score };
  }
  return null;
}

export function generateLevel(spec: GenSpec): Level | null {
  return buildCandidate(spec)?.level ?? null;
}

/**
 * 走廊关（长链专用生成器）：用墙把棋盘挖成一条**一格雷廊**，光源从走廊头进来，
 * 靶放在走廊尾，每个拐角都必须由玩家摆一片镜面转向——于是 par 就等于"拐角数 + 转向代价"。
 *
 * 为什么不用随机游走 + 反证：8×8/9×9 的开阔棋盘上"一两个镜子绕过去"的截径太多，
 * 生成期反证要几万节点还经常证不完；而一格雷廊把可达集合压到走廊格上，
 * 求解器既好证、玩家也看得懂（墙不是装饰，是承重结构）。
 */
export function generateCorridor(
  spec: GenSpec & { readonly parTarget: number; readonly fixedPrism?: boolean },
  seed: number,
): Candidate | null {
  const par = spec.parTarget;
  // 拐角数 b 与转向代价 rotSum 一起决定 par = b + rotSum。先定 b，再找 rotSum = par - b 的走廊。
  for (let bends = 2; bends <= par - 1; bends++) {
    const rotBudget = par - bends;
    // 镜面转 45°：左转与右转的朝向代价分别是 0 与 2，所以只有偶数 rotBudget 能凑出来，dfs 自己会拒
    for (let attempt = 0; attempt < 30; attempt++) {
      const built = tryCorridor(spec, seed + attempt * 7919 + bends * 104_729, bends, rotBudget);
      if (built !== null) return built;
    }
  }
  return null;
}

function tryCorridor(
  spec: GenSpec & { readonly parTarget: number; readonly fixedPrism?: boolean },
  seed: number,
  bends: number,
  rotBudget: number,
): Candidate | null {
  const rng = mulberry32(seed);
  const { w, h } = spec.grid;
  const par = spec.parTarget;
  const start = randomSource(rng, spec.grid, spec.sourceColors?.[0] ?? "red");
  const visited = new Set<string>([cellKey(start.cell)]);
  const path: Cell[] = [start.cell];
  const pieces: PlacedPiece[] = [];

  const touching = (c: Cell, prev: Cell): boolean => {
    for (const d of [0, 1, 2, 3] as const) {
      const [dx, dy] = DIR_VECTOR[d];
      const n = { x: c.x + dx, y: c.y + dy };
      if (n.x === prev.x && n.y === prev.y) continue;
      if (visited.has(cellKey(n))) return true;
    }
    return false;
  };

  /**
   * `cell` 是光束当前所在的格，`dir` 是它进来的方向。
   * 转向时镜面就摆在**当前格**（光束正是在这里拐弯），下一格沿新方向走一格。
   */
  const step = (cell: Cell, nx: number, ny: number): Cell | null => {
    const n = { x: cell.x + nx, y: cell.y + ny };
    if (n.x < 0 || n.y < 0 || n.x >= w || n.y >= h) return null;
    if (visited.has(cellKey(n)) || touching(n, cell)) return null;
    return n;
  };

  const dfs = (cell: Cell, dir: Dir, usedBends: number, rotSum: number, straight: number): boolean => {
    if (path.length > w * h) return false;
    // 拐角造够、且最后一段至少走过一格（靶落在走廊尾），朝向代价交给外层核账：
    // par = 拐角数 + 各拐角镜面朝向代价，对不上就换 seed，不在搜索里死磕精确和。
    if (usedBends === bends && straight >= 1) {
      return rotSum + usedBends === par;
    }
    if (usedBends > bends || rotSum > rotBudget) return false;

    const options: { dir: Dir; cell: Cell; rotation: Rotation | null }[] = [];
    const [dx, dy] = DIR_VECTOR[dir];
    const straightCell = step(cell, dx, dy);
    if (straightCell !== null) options.push({ dir, cell: straightCell, rotation: null });
    // 转向只在"刚直行过至少一格"后才允许：否则会贴出一串相邻的 90° 扭结，看着不像走廊
    if (usedBends < bends && straight >= 1) {
      for (const turn of [-1, 1] as const) {
        const nd = ((dir + turn + 4) % 4) as Dir;
        const rot = rotationFor(dir, nd);
        if (rot === null) continue;
        const [ax, ay] = DIR_VECTOR[nd];
        const turned = step(cell, ax, ay);
        if (turned === null) continue;
        options.push({ dir: nd, cell: turned, rotation: rot });
      }
    }
    // 打乱选项顺序：同一 seed 出同一关，但不同 seed 能长出不同走廊
    options.sort(() => rng() - 0.5);

    for (const opt of options) {
      const k = cellKey(opt.cell);
      visited.add(k);
      path.push(opt.cell);
      if (opt.rotation === null) {
        if (dfs(opt.cell, opt.dir, usedBends, rotSum, straight + 1)) return true;
      } else {
        // 镜面在拐弯的当前格，不在新格
        pieces.push({ kind: "mirror", cell, rotation: opt.rotation });
        if (dfs(opt.cell, opt.dir, usedBends + 1, rotSum + opt.rotation, 0)) return true;
        pieces.pop();
      }
      path.pop();
      visited.delete(k);
    }
    return false;
  };

  if (!dfs(start.cell, start.dir, 0, 0, 0)) {
    return null;
  }

  const target: Target = { cell: path[path.length - 1]!, color: start.color };
  const occupied = new Set<string>([...path.map(cellKey), cellKey(start.cell)]);
  const walls: Cell[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!occupied.has(cellKey({ x, y }))) walls.push({ x, y });
    }
  }

  let level: Level = {
    id: `corridor-${String(seed)}`,
    chapter: spec.chapter,
    title: "corridor",
    rulesetVersion: RULESET_VERSION,
    grid: spec.grid,
    walls,
    sources: [start],
    targets: [target],
    fixedPieces: [],
    budget: { mirrors: pieces.length, prisms: 0, slits: 0 },
    par: 0,
    solution: [],
  };
  if (!trace(level, pieces).solved) {
    return null;
  }

  // 预置棱镜（第 5 章收官关的机制展示）：在走廊的某段直行上嵌一片棱镜，
  // 白束进去变红、靶也改成红，玩家摆的镜面一片不少 ⇒ par 不变。
  if (spec.fixedPrism === true) {
    const mirrorCells = new Set(pieces.map((p) => cellKey(p.cell)));
    const straightCells: Cell[] = [];
    for (let i = 1; i < path.length - 1; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const c = path[i + 1]!;
      const collinear = (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
      if (!collinear || mirrorCells.has(cellKey(b))) continue;
      straightCells.push(b);
    }
    if (straightCells.length === 0) return null;
    const prismCell = straightCells[Math.floor(straightCells.length / 2)]!;
    const withPrism: Level = {
      ...level,
      fixedPieces: [{ kind: "prism", cell: prismCell }],
      targets: [{ cell: level.targets[0]!.cell, color: "red" }],
    };
    if (!trace(withPrism, pieces).solved) return null;
    level = withPrism;
  }

  const solved = solve(level, { maxCost: par, maxNodes: 200_000 });
  if (!solved.solved || solved.par !== par || solved.moves === null) {
    return null;
  }
  const scored = scoreLevel({ ...level, par, solution: solved.moves }, { maxCost: par, strict: solved });
  if (scored.reasons.length > 0) {
    return null;
  }
  return { level: { ...level, par, solution: solved.moves }, score: scored };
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
  out.sort((a, b) => (b.score.par ?? 0) - (a.score.par ?? 0) || b.score.pieces - a.score.pieces);
  return out;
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
