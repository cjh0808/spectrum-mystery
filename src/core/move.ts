/**
 * 合法动作空间 —— "能摆哪、还能摆几个、转一次算几步"的唯一来源。
 *
 * 铁律的第二半：游戏侧（点击）与求解器侧（BFS）都必须只认这里的 legalMoves / applyMove。
 * 任何一处自己判断"这格能不能放"，就等着 50 关没法自动验证。
 */

import { nextSlitColor } from "./rules.ts";
import { evaluate, type LevelState } from "./state.ts";
import {
  PIECE_KINDS,
  sameCell,
  type Budget,
  type Cell,
  type Level,
  type Move,
  type PieceKind,
  type PlacedPiece,
  type PrimaryColor,
  type Rotation,
} from "./types.ts";

/** 计步口径（拍板 2026-12-25）：摆 1 步、转 1 步、回收 0 步 */
export function stepCost(move: Move): number {
  return move.kind === "remove" ? 0 : 1;
}

/** 一串动作的总步价（par / 求解器 / 计步器共用同一口径） */
export function totalCost(moves: readonly Move[]): number {
  return moves.reduce((sum, move) => sum + stepCost(move), 0);
}

/** 三类件 → 配额字段名（摆放闸门与游戏层读剩余配额共用一张表） */
export function budgetKey(kind: PieceKind): keyof Budget {
  return kind === "mirror" ? "mirrors" : kind === "prism" ? "prisms" : "slits";
}

/** 已用掉的配额 */
export function usedBudget(pieces: readonly PlacedPiece[]): Budget {
  return {
    mirrors: pieces.filter((p) => p.kind === "mirror").length,
    prisms: pieces.filter((p) => p.kind === "prism").length,
    slits: pieces.filter((p) => p.kind === "slit").length,
  };
}

/** 剩余配额 */
export function remainingBudget(level: Level, pieces: readonly PlacedPiece[]): Budget {
  const used = usedBudget(pieces);
  return {
    mirrors: level.budget.mirrors - used.mirrors,
    prisms: level.budget.prisms - used.prisms,
    slits: level.budget.slits - used.slits,
  };
}

/** 不可摆放的格子：墙、预置物、光源、目标 */
export function blockedCells(level: Level): readonly Cell[] {
  return [
    ...level.walls,
    ...level.fixedPieces.map((p) => p.cell),
    ...level.sources.map((s) => s.cell),
    ...level.targets.map((t) => t.cell),
  ];
}

/** 新摆放物件的默认形态：镜面 "/"、棱镜、狭缝红光（游戏层"点空格摆一件"也走这里） */
export function defaultPiece(kind: PieceKind, cell: Cell): PlacedPiece {
  switch (kind) {
    case "mirror":
      return { kind: "mirror", cell, rotation: 0 };
    case "prism":
      return { kind: "prism", cell };
    case "slit":
      return { kind: "slit", cell, passColor: "red" };
  }
}

export function legalMoves(level: Level, state: LevelState): Move[] {
  const blocked = blockedCells(level);
  const remaining = remainingBudget(level, state.pieces);
  const moves: Move[] = [];

  // 1) 摆放：空格 + 配额未用尽
  for (let y = 0; y < level.grid.h; y++) {
    for (let x = 0; x < level.grid.w; x++) {
      const cell: Cell = { x, y };
      if (blocked.some((b) => sameCell(b, cell))) continue;
      if (state.pieces.some((p) => sameCell(p.cell, cell))) continue;
      for (const kind of PIECE_KINDS) {
        if (remaining[budgetKey(kind)] > 0) {
          moves.push({ kind: "place", piece: defaultPiece(kind, cell) });
        }
      }
    }
  }

  // 2) 已有物件：可转、可回收（棱镜不转，只能回收）
  for (const p of state.pieces) {
    if (p.kind !== "prism") moves.push({ kind: "rotate", cell: p.cell });
    moves.push({ kind: "remove", cell: p.cell });
  }

  return moves;
}

/** 转一下：镜面走 4 档，狭缝轮换颜色，棱镜不动 */
function rotatePiece(piece: PlacedPiece): PlacedPiece {
  switch (piece.kind) {
    case "mirror":
      return { ...piece, rotation: (((piece.rotation + 1) % 4) as Rotation) };
    case "slit":
      return { ...piece, passColor: nextSlitColor(piece.passColor as PrimaryColor) };
    case "prism":
      return piece;
  }
}

/** 运行时形状闸：TypeScript 只在编译期拦，JS 调用/存档回放/生成器都能塞进畸形值 */
function assertShape(piece: PlacedPiece): void {
  if (piece.kind === "mirror") {
    const r: number = piece.rotation;
    if (!Number.isInteger(r) || r < 0 || r > 3) {
      throw new Error(`mirror.rotation 必须是 0..3 的整数，收到 ${String(r)}`);
    }
  } else if (piece.kind === "slit") {
    const c = piece.passColor;
    if (c !== "red" && c !== "green" && c !== "blue") {
      throw new Error(`slit.passColor 只能是 red/green/blue，收到 ${String(c)}`);
    }
  }
}

/** 把"这步能不能走"收成一处：legalMoves 只发合法的，applyMove 自己也要再闸一遍 */
function assertPlaceLegal(level: Level, state: LevelState, piece: PlacedPiece): void {
  assertShape(piece);
  const { x, y } = piece.cell;
  if (x < 0 || y < 0 || x >= level.grid.w || y >= level.grid.h) {
    throw new Error(`越界：(${x},${y}) 不在 ${level.grid.w}×${level.grid.h} 内`);
  }
  const blocked = blockedCells(level).some((b) => sameCell(b, piece.cell));
  if (blocked) throw new Error(`该格不可摆放：(${x},${y}) 是墙/光源/目标/预置物`);
  if (state.pieces.some((p) => sameCell(p.cell, piece.cell))) {
    throw new Error(`该格已有物件：(${x},${y})`);
  }
  if (remainingBudget(level, state.pieces)[budgetKey(piece.kind)] <= 0) {
    throw new Error(`配额已用尽，不能再摆 ${piece.kind}`);
  }
}

function pieceAt(state: LevelState, cell: Cell): PlacedPiece {
  const found = state.pieces.find((p) => sameCell(p.cell, cell));
  if (!found) throw new Error(`该格没有可操作的物件：(${cell.x},${cell.y})`);
  return found;
}

export function applyMove(level: Level, state: LevelState, move: Move): LevelState {
  let pieces: readonly PlacedPiece[];

  switch (move.kind) {
    case "place": {
      // 闸门在这里：位置、占用、配额一次查完，求解器与游戏都绕不过去
      assertPlaceLegal(level, state, move.piece);
      pieces = [...state.pieces, move.piece];
      break;
    }
    case "rotate": {
      const p = pieceAt(state, move.cell);
      if (p.kind === "prism") throw new Error("棱镜不可转：prism 没有 rotation");
      pieces = state.pieces.map((p) => (sameCell(p.cell, move.cell) ? rotatePiece(p) : p));
      break;
    }
    case "remove": {
      pieceAt(state, move.cell);
      pieces = state.pieces.filter((p) => !sameCell(p.cell, move.cell));
      break;
    }
  }

  return { ...state, pieces, steps: state.steps + stepCost(move), lastTrace: null };
}

/** 一步到位：改状态 + 立刻重判（游戏里每次点击后调用） */
export function playMove(level: Level, state: LevelState, move: Move): LevelState {
  return evaluate(level, applyMove(level, state, move));
}
