/**
 * 光线追踪 —— 判定的唯一实现。**游戏与求解器都只调它。**
 *
 * 契约（改动必须升级 RULESET_VERSION 并同步 docs/03_判定契约.md）：
 *   1. 物件恒在格心，光沿格心→格心整数直线走；方向 4 个。
 *   2. 单束光最多反射 MAX_BOUNCES 次，超限该束作废（不抛异常）。
 *   3. 两束光交叉互不影响。
 *   4. 光斑吸光：到达即停止该束，不继续传播；打墙同样吸收作废（endReason = "wall"）。
 *   5. 光束数上限 MAX_BEAMS、步进上限 TRACE_STEPS，超限按"作废"处理。
 *   6. solved = 每个 targets 都被命中且颜色精确匹配（beams 之和再按叠色表合成）。
 *   7. opts.ignoreColor = 难度方法论里的"无视颜色"那把尺子：叠色恒真、棱镜不分叉。
 *   8. 第二参数只放**玩家**物件；level.fixedPieces 由 trace 自己合并（调用方不许先合并）。
 *
 * 现状：已实现（a296f86 起），行为由 tests/trace.test.ts 锁死。
 */

import {
  MAX_BEAMS,
  MAX_BOUNCES,
  TRACE_STEPS,
  mixColors,
  orientOf,
  reflect,
} from "./rules.ts";
import { DIR_VECTOR } from "./types.ts";
import type { Cell, Color, Dir, Level, PlacedPiece } from "./types.ts";

/** 一段直线：从某格沿 dir 走到下一事件点（含起点格，不含终点格） */
export interface Segment {
  readonly dir: Dir;
  readonly cells: readonly Cell[];
}

export type BeamEndReason =
  | "target" // 落靶被吸收
  | "wall" // 打墙被吸收
  | "slit" // 被狭缝挡下（放行色不匹配）
  | "prism" // 进棱镜：入射束终止，换成三束子光
  | "out" // 出界
  | "loop" // 回到走过的位置（环）
  | "budget" // 反射次数 / 步进预算耗尽
  | "beam-cap"; // 光束数超上限

export interface Beam {
  readonly color: Color;
  readonly segments: readonly Segment[];
  readonly endReason: BeamEndReason;
}

export interface TargetHit {
  readonly targetIndex: number;
  readonly required: Color;
  /** 落到该光斑的光束数 */
  readonly beams: number;
  /** 落到该光斑的每束光的颜色（原始，不合成）——结算文案与"无视颜色"尺子都靠它 */
  readonly landed: readonly Color[];
  /** 按叠色表合成后的颜色；没有光落靶或叠色非法时为 null */
  readonly actual: Color | null;
  /**
   * 判定顺序（写 trace 的人必须按这个顺序赋值）：
   * landed 为空 → none；**ignoreColor 时到此为止判 matched**（光到了就算够得着，叠色一概不管）；
   * 否则合成 null → invalid-mix；actual !== required → color-mismatch；否则 matched。
   * ignoreColor 的 TraceResult **不得**进 isSolved（isSolved 要求 assumed==="strict"）。
   */
  readonly reason: "matched" | "none" | "invalid-mix" | "color-mismatch";
  readonly matched: boolean;
}

export interface TraceOptions {
  /** 默认 RULESET_VERSION 对应的 MAX_BOUNCES */
  readonly maxBounces?: number;
  /** "无视颜色"尺子：叠色恒真、棱镜只走直行 */
  readonly ignoreColor?: boolean;
}

export interface TraceResult {
  readonly beams: readonly Beam[];
  /** 与 level.targets 一一对应，未命中的也列出来（省得调用方反查） */
  readonly hits: readonly TargetHit[];
  readonly solved: boolean;
  /** 本次判定用的是哪把尺子，防止上层误用 colorblind 结果当通关 */
  readonly assumed: "strict" | "colorblind";
}

function cellKey(c: Cell): string {
  return `${c.x},${c.y}`;
}

function isOutOfBounds(c: Cell, w: number, h: number): boolean {
  return c.x < 0 || c.y < 0 || c.x >= w || c.y >= h;
}

interface BeamTask {
  readonly cell: Cell;
  readonly dir: Dir;
  readonly color: Color;
}

export function trace(
  level: Level,
  pieces: readonly PlacedPiece[],
  opts?: TraceOptions,
): TraceResult {
  const maxBounces = opts?.maxBounces ?? MAX_BOUNCES;
  const ignoreColor = opts?.ignoreColor ?? false;

  const pieceByKey = new Map<string, PlacedPiece>();
  for (const p of level.fixedPieces) {
    pieceByKey.set(cellKey(p.cell), p);
  }
  for (const p of pieces) {
    if (pieceByKey.has(cellKey(p.cell))) {
      throw new Error(`玩家物件压在预置物上：(${p.cell.x},${p.cell.y}) —— 预置物是锁死的，不许被覆盖`);
    }
    pieceByKey.set(cellKey(p.cell), p);
  }

  const walls = new Set<string>();
  for (const w of level.walls) {
    walls.add(cellKey(w));
  }

  const sourceCells = new Set<string>();
  for (const s of level.sources) {
    sourceCells.add(cellKey(s.cell));
  }

  const targetIndexByKey = new Map<string, number[]>();
  for (let i = 0; i < level.targets.length; i++) {
    const t = level.targets[i]!;
    const k = cellKey(t.cell);
    const existing = targetIndexByKey.get(k);
    if (existing) {
      existing.push(i);
    } else {
      targetIndexByKey.set(k, [i]);
    }
  }

  const landedByTarget: Color[][] = level.targets.map(() => []);
  const beamsOut: Beam[] = [];
  const queue: BeamTask[] = [];
  let beamCount = 0;
  let globalSteps = 0;
  let capMarked = false;

  const pushBeam = (beam: Beam): void => {
    beamsOut.push(beam);
  };

  const pushBeamCap = (color: Color): void => {
    beamsOut.push({ color, segments: [], endReason: "beam-cap" });
    beamCount++;
  };

  const enqueueOrCap = (tasks: readonly BeamTask[]): void => {
    const remaining = MAX_BEAMS - beamCount;
    if (tasks.length > remaining) {
      const n = Math.max(0, remaining);
      for (let i = 0; i < n; i++) beamCount++, queue.push(tasks[i]!);
      // 超限：整次 trace 只留一条标记束，说明"这里有光被上限掐掉了"（记录数最多 MAX_BEAMS+1）
      if (!capMarked) {
        capMarked = true;
        beamsOut.push({ color: tasks[n]?.color ?? tasks[0]!.color, segments: [], endReason: "beam-cap" });
      }
      return;
    }
    for (const t of tasks) {
      beamCount++;
      queue.push(t);
    }
  };

  for (const s of level.sources) {
    if (beamCount >= MAX_BEAMS) {
      if (!capMarked) {
        capMarked = true;
        pushBeamCap(s.color);
      }
    } else {
      beamCount++;
      queue.push({ cell: s.cell, dir: s.dir, color: s.color });
    }
  }

  const finishBeam = (
    color: Color,
    segments: Segment[],
    dir: Dir,
    segCells: readonly Cell[],
    endReason: BeamEndReason,
    includeCurrentSegment: boolean,
  ): void => {
    const finalSegments = segments.slice();
    if (includeCurrentSegment) {
      finalSegments.push({ dir, cells: segCells });
    }
    pushBeam({ color, segments: finalSegments, endReason });
  };

  while (queue.length > 0) {
    const task = queue.shift()!;
    let cell: Cell = task.cell;
    let dir: Dir = task.dir;
    const color = task.color;
    let bounces = 0;
    let segCells: Cell[] = [];
    const segments: Segment[] = [];
    const visited = new Set<string>();
    let ended = false;

    while (!ended) {
      const visitKey = `${cell.x},${cell.y},${dir}`;
      if (visited.has(visitKey)) {
        finishBeam(color, segments, dir, segCells, "loop", segCells.length > 0);
        ended = true;
        break;
      }
      visited.add(visitKey);

      if (globalSteps >= TRACE_STEPS) {
        finishBeam(color, segments, dir, segCells, "budget", segCells.length > 0);
        ended = true;
        break;
      }

      const dv = DIR_VECTOR[dir];
      const next: Cell = { x: cell.x + dv[0], y: cell.y + dv[1] };
      globalSteps++;

      if (isOutOfBounds(next, level.grid.w, level.grid.h)) {
        finishBeam(color, segments, dir, segCells, "out", true);
        ended = true;
        break;
      }

      const nextKey = cellKey(next);
      if (walls.has(nextKey)) {
        finishBeam(color, segments, dir, segCells, "wall", true);
        ended = true;
        break;
      }

      // step 6: record cell first, then judge event
      segCells.push(next);

      const piece = pieceByKey.get(nextKey);
      if (piece) {
        if (piece.kind === "mirror") {
          const newDir = reflect(dir, orientOf(piece.rotation));
          if (newDir === null) {
            const cellsBefore = segCells.slice(0, -1);
            finishBeam(color, segments, dir, cellsBefore, "wall", true);
            ended = true;
            break;
          }
          if (newDir === dir) {
            // Parallel pass-through on "—" or "|": no bounce, no segment break.
            cell = next;
            continue;
          }
          // 反射次数上限在"真要反射"之前判：上限 24 就只允许 24 次，第 25 次不执行
          if (bounces >= maxBounces) {
            const cellsBeforeMirror = segCells.slice(0, -1);
            finishBeam(color, segments, dir, cellsBeforeMirror, "budget", true);
            ended = true;
            break;
          }
          const cellsBeforeMirror = segCells.slice(0, -1);
          segments.push({ dir, cells: cellsBeforeMirror });
          bounces++;
          dir = newDir;
          segCells = [];
          cell = next;
          continue;
        }

        if (piece.kind === "prism") {
          const cellsBeforePrism = segCells.slice(0, -1);
          segments.push({ dir, cells: cellsBeforePrism });
          // 入射束在棱镜处终止（"prism"），路径要留在 beams 里，否则画面上看不到光源到棱镜这段
          finishBeam(color, segments, dir, [], "prism", false);
          ended = true;

          if (ignoreColor) {
            enqueueOrCap([{ cell: next, dir, color }]);
          } else {
            const left = ((dir + 3) % 4) as Dir;
            const right = ((dir + 1) % 4) as Dir;
            enqueueOrCap([
              { cell: next, dir, color: "red" },
              { cell: next, dir: left, color: "green" },
              { cell: next, dir: right, color: "blue" },
            ]);
          }
          break;
        }

        if (piece.kind === "slit") {
          if (ignoreColor || color === piece.passColor) {
            // pass through: keep slit cell in segCells
            cell = next;
            continue;
          }
          const cellsBeforeSlit = segCells.slice(0, -1);
          finishBeam(color, segments, dir, cellsBeforeSlit, "slit", true);
          ended = true;
          break;
        }
      }

      const targetIndices = targetIndexByKey.get(nextKey);
      if (targetIndices && targetIndices.length > 0) {
        for (const ti of targetIndices) {
          landedByTarget[ti]!.push(color);
        }
        const cellsBeforeTarget = segCells.slice(0, -1);
        finishBeam(color, segments, dir, cellsBeforeTarget, "target", true);
        ended = true;
        break;
      }

      if (sourceCells.has(nextKey)) {
        // pass through source cell
        cell = next;
        continue;
      }

      // normal empty cell
      cell = next;
      continue;
    }

    if (!ended) {
      // Defensive fallback; should not be reached.
      finishBeam(color, segments, dir, segCells, "budget", true);
    }
  }

  const hits: TargetHit[] = level.targets.map((t, i) => {
    const landed = landedByTarget[i]!;
    const actual = mixColors(landed);
    let reason: TargetHit["reason"];
    let matched: boolean;
    if (landed.length === 0) {
      reason = "none";
      matched = false;
    } else if (ignoreColor) {
      // "无视颜色"尺子：光到了就算够得着，叠色是否成立一概不管
      reason = "matched";
      matched = true;
    } else if (actual === null) {
      reason = "invalid-mix";
      matched = false;
    } else if (actual !== t.color) {
      reason = "color-mismatch";
      matched = false;
    } else {
      reason = "matched";
      matched = true;
    }
    return {
      targetIndex: i,
      required: t.color,
      beams: landed.length,
      landed,
      actual,
      reason,
      matched,
    };
  });

  const assumed: TraceResult["assumed"] = ignoreColor ? "colorblind" : "strict";
  const solved = level.targets.length > 0 && hits.every((h) => h.matched);

  return { beams: beamsOut, hits, solved, assumed };
}
