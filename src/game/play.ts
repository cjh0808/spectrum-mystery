/**
 * 玩法控制层 —— 把"点到哪一格"翻译成 core 的 Move，并维护工具条选中、步数与结算。
 *
 * 为什么单独一层：core 只认 Move（判定唯一来源），DOM 只认像素，
 * 中间这段"这一下点击到底算摆放、旋转还是回收"必须可测且只有一份。
 * 本文件是纯函数：不碰 DOM、不读时钟（now 由调用方传入），测试可以直接驱动。
 *
 * 交互口径（2026-12-26 用户拍板）：
 *   底部工具条选件 → 点空格 = 摆当前件；点已有件 = 转（镜面 45°）
 *   → 镜面同格 300ms 内再点一下 = 回收；棱镜没有可转的东西，点一下就是回收
 *   → 收掉"你自己刚摆的那一件"时连那 1 步一起退（净步 0）；收掉更早摆的件不额外计步，
 *     但当初摆它的 1 步不退（回收 0 步 = 回收这个动作本身不要钱，不是把旧账抹掉）
 *   狭缝在判定层存活、在工具条下线（docs/04 §6），所以这里只有镜面/棱镜进 PLAY_KINDS。
 */

import {
  budgetKey,
  blockedCells,
  createState,
  defaultPiece,
  evaluate,
  isSolved,
  playMove,
  remainingBudget,
  sameCell,
  type Cell,
  type Level,
  type LevelState,
  type Move,
  type PieceKind,
  type PlacedPiece,
} from "../core/index.ts";

/** 同格二次点击的判定窗口（毫秒）：第二次按"回收"处理 */
export const DOUBLE_TAP_MS = 300;

export const KIND_NAME: Readonly<Record<PieceKind, string>> = {
  mirror: "镜面",
  prism: "棱镜",
  slit: "狭缝",
};

/**
 * 工具条上能选的件。狭缝判定层留着（`core` 有实现有测试），但**不进工具条**：
 * 它和镜面成本打平（狭缝挡非放行色 1 步、换色再 1 步；镜面摆下来默认 "/"，摆成 "\" 再 1 步），
 * 而现有 50 关的 `budget.slits` 全为 0——留着就是个永远 ×0 的死按钮（docs/04 §6）。
 */
export const PLAY_KINDS: readonly PieceKind[] = ["mirror", "prism"];

export interface Play {
  readonly level: Level;
  readonly state: LevelState;
  /** 工具条选中的件：点空格时摆的就是它 */
  readonly kind: PieceKind;
  /** 上一次成功的点击：双击回收要退回到它之前的状态 */
  readonly lastTap: {
    readonly cell: Cell;
    readonly before: LevelState;
    readonly at: number;
  } | null;
  /** 最近一次点击的反馈（为什么没反应 / 已回收）；null = 正常 */
  readonly notice: string | null;
}

export interface PlayView {
  readonly steps: number;
  readonly par: number;
  readonly solved: boolean;
  /** 通关且没多花一步 */
  readonly optimal: boolean;
  readonly remaining: Readonly<Record<PieceKind, number>>;
}

/** 开一关：先判一次，让 lastTrace 有值（不判就没光束可画） */
export function start(level: Level, kind: PieceKind = "mirror"): Play {
  return {
    level,
    state: evaluate(level, createState(level)),
    kind,
    lastTap: null,
    notice: null,
  };
}

/** 重置本关（保留工具条选中，免得每次重来都要重新选件） */
export function restart(play: Play): Play {
  return start(play.level, play.kind);
}

/** 换工具条选中；清掉 lastTap，避免"换件 + 点同格"被误判成双击 */
export function select(play: Play, kind: PieceKind): Play {
  return { ...play, kind, lastTap: null, notice: null };
}

function findPiece(pieces: readonly PlacedPiece[], cell: Cell): PlacedPiece | null {
  return pieces.find((p) => sameCell(p.cell, cell)) ?? null;
}

/** 为什么这格不能摆（墙 / 光源 / 目标 / 预置物），给玩家的提示用 */
function blockedReason(level: Level, cell: Cell): string | null {
  if (level.walls.some((c) => sameCell(c, cell))) return "这格是墙";
  if (level.sources.some((s) => sameCell(s.cell, cell))) return "这格是光源，光从这里出发";
  if (level.targets.some((t) => sameCell(t.cell, cell))) return "这格是目标光斑，要留给光";
  if (level.fixedPieces.some((p) => sameCell(p.cell, cell))) return "这格有预置物，动不了";
  return null;
}

/** 走一步并记下"点之前"的状态（双击回收要靠它回滚） */
function record(play: Play, cell: Cell, now: number, move: Move): Play {
  return {
    ...play,
    state: playMove(play.level, play.state, move),
    lastTap: { cell, before: play.state, at: now },
    notice: null,
  };
}

/**
 * 点一下某格 —— 唯一的入口。
 * 不合法不抛错、不改步数，只把原因写进 notice（误点不罚，见 docs/01 §5）。
 */
export function tap(play: Play, cell: Cell, now: number): Play {
  const last = play.lastTap;

  // ① 双击 = 回收：先退回到"上一击之前"，再删掉那格 → 净步数不涨
  if (last !== null && sameCell(last.cell, cell) && now - last.at <= DOUBLE_TAP_MS) {
    const recycling = findPiece(play.state.pieces, cell);
    const reverted = evaluate(play.level, last.before);
    const state =
      findPiece(reverted.pieces, cell) === null
        ? reverted // 上一击才摆上去的：退回后已经是空的，不用再删
        : playMove(play.level, reverted, { kind: "remove", cell });
    return {
      ...play,
      state,
      lastTap: null,
      notice: recycling === null ? null : `已回收${KIND_NAME[recycling.kind]}`,
    };
  }

  // ② 已有件：镜面转 45°、狭缝换色、棱镜不动
  const piece = findPiece(play.state.pieces, cell);
  if (piece !== null) {
    if (piece.kind === "prism") {
      // 棱镜没有可转的东西，所以"点一下"就是回收：不依赖双击窗口，
      // 否则错过 300ms 或点过别的格子后就再也拿不回来（38 关的棱镜预算只有 1 片）。
      // 如果这片棱镜就是上一击摆的，连那 1 步一起退回（与镜面双击回收同一口径）。
      const state =
        last !== null && sameCell(last.cell, cell)
          ? evaluate(play.level, last.before)
          : playMove(play.level, play.state, { kind: "remove", cell });
      return {
        ...play,
        state,
        lastTap: null,
        notice: "已回收棱镜（点空格放回去）",
      };
    }
    return record(play, cell, now, { kind: "rotate", cell });
  }

  // ③ 空格：不能摆的先拦，再看配额
  const blocked = blockedCells(play.level).some((b) => sameCell(b, cell));
  if (blocked) {
    return { ...play, lastTap: null, notice: blockedReason(play.level, cell) ?? "这格不能摆" };
  }
  if (remainingBudget(play.level, play.state.pieces)[budgetKey(play.kind)] <= 0) {
    return { ...play, lastTap: null, notice: `${KIND_NAME[play.kind]}配额已用完` };
  }
  return record(play, cell, now, { kind: "place", piece: defaultPiece(play.kind, cell) });
}

/** HUD 要的一切都在这里算好，main.ts 只负责贴到 DOM 上 */
export function view(play: Play): PlayView {
  const left = remainingBudget(play.level, play.state.pieces);
  const solved = isSolved(play.state);
  return {
    steps: play.state.steps,
    par: play.level.par,
    solved,
    optimal: solved && play.state.steps === play.level.par,
    remaining: { mirror: left.mirrors, prism: left.prisms, slit: left.slits },
  };
}
