/**
 * 领域类型 —— 唯一的"语言定义"。此处只允许出现类型与常量：
 * 不放逻辑、不放 I/O、不碰 DOM。改动必须同步 docs/03_判定契约.md 与 RULESET_VERSION。
 *
 * 坐标系（2026-12-25 拍板）：屏幕坐标，x 向右、y 向下；物件恒在格心，
 * 光沿格心→格心的整数直线传播。
 */

/** 方向索引：0 东 / 1 南 / 2 西 / 3 北（顺时针递增） */
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: readonly Dir[] = [0, 1, 2, 3];
export const DIR_NAME: Readonly<Record<Dir, string>> = { 0: "东", 1: "南", 2: "西", 3: "北" };
export const DIR_VECTOR: Readonly<Record<Dir, readonly [number, number]>> = {
  0: [1, 0],
  1: [0, 1],
  2: [-1, 0],
  3: [0, -1],
};

/** 三原色。光束与目标只会是这七种颜色之一。 */
export type PrimaryColor = "red" | "green" | "blue";
export type Color = PrimaryColor | "yellow" | "cyan" | "magenta" | "white";

/**
 * 镜面朝向（字符只用于关卡 JSON 的可读性，core 内部一律用 Rotation 整数）。
 * "/" 与 "\\" 是斜镜，"—" 与 "|" 是平/竖镜（光束平行时会穿过，见 rules.reflect）。
 */
export type MirrorOrient = "/" | "\\" | "—" | "|";
/** 顺时针旋转 90° 的循环顺序（rules.rotateCW 即取其下一个） */
export const MIRROR_ORDER: readonly MirrorOrient[] = ["/", "\\", "—", "|"];
/** 旋转档位，等于 MIRROR_ORDER 的下标 */
export type Rotation = 0 | 1 | 2 | 3;

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface GridSize {
  readonly w: number;
  readonly h: number;
}

/** 关卡棋盘上限（渲染与生成器共用，禁止再写字面量 10） */
export const MAX_GRID = 10;

export interface LightSource {
  readonly cell: Cell;
  readonly dir: Dir;
  readonly color: Color;
}

export interface Target {
  readonly cell: Cell;
  /** 必须精确匹配的颜色 */
  readonly color: Color;
}

/**
 * 玩家可摆放的三类物件。
 * - mirror：可转（4 档）
 * - prism：不可转，扇出形状固定（红直行、绿左偏、蓝右偏）
 * - slit：不可转，"点一下"轮换放行颜色 red→green→blue
 */
export interface MirrorPiece {
  readonly kind: "mirror";
  readonly cell: Cell;
  readonly rotation: Rotation;
}
export interface PrismPiece {
  readonly kind: "prism";
  readonly cell: Cell;
}
export interface SlitPiece {
  readonly kind: "slit";
  readonly cell: Cell;
  readonly passColor: PrimaryColor;
}
export type PlacedPiece = MirrorPiece | PrismPiece | SlitPiece;
export type PieceKind = PlacedPiece["kind"];
export const PIECE_KINDS: readonly PieceKind[] = ["mirror", "prism", "slit"];

export interface Budget {
  readonly mirrors: number;
  readonly prisms: number;
  readonly slits: number;
}

export interface Level {
  readonly id: string;
  readonly chapter: number;
  readonly title: string;
  /** 规则版本：规则一改、旧关卡 par 全部作废，靠它检测 */
  readonly rulesetVersion: string;
  readonly grid: GridSize;
  readonly walls: readonly Cell[];
  readonly sources: readonly LightSource[];
  readonly targets: readonly Target[];
  /** 预置物：锁死不可动、不占预算、不计步 */
  readonly fixedPieces: readonly PlacedPiece[];
  readonly budget: Budget;
  /** 最少总步数（摆 1 步 / 转 1 步 / 回收 0 步），由求解器算出 */
  readonly par: number;
  /** 生成器给出的一组最优解，用于 par 自检（见 tools/score.ts） */
  readonly solution: readonly PlacedPiece[];
}

/** 整数键：求解器里避免每个格点都 new 一个对象 */
export function cellIndex(cell: Cell, w: number): number {
  return cell.y * w + cell.x;
}

export function cellFromIndex(index: number, w: number): Cell {
  return { x: index % w, y: Math.floor(index / w) };
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}
