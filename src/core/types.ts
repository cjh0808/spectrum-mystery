/**
 * 领域类型 —— 全项目唯一的"关卡长什么样"的定义。
 *
 * 铁律：这个文件只能有类型和纯数据常量，不能有判定逻辑、不能碰 DOM。
 * 游戏（src/）、生成器（tools/）、测试（tests/）都从这里取类型，所以三者对
 * "一个格子是什么"永远不会有两种理解 —— 这是"求解器与游玩判定永不漂移"的地基。
 */

/** 方向：0=东 1=南 2=西 3=北（屏幕坐标，y 轴向下，顺时针编号） */
export type Dir = 0 | 1 | 2 | 3;

/** 光色：三原色 + 三种叠加色 + 白（三色同斑） */
export type Color = "red" | "green" | "blue" | "yellow" | "cyan" | "magenta" | "white";

/** 镜面朝向：`/` `\` 是 45° 斜面，`—` `|` 是平/竖面（把光原路打回） */
export type MirrorOrient = "/" | "\\" | "—" | "|";

/** 网格坐标：整数格，左上角为 (0,0) */
export interface Cell {
  readonly x: number;
  readonly y: number;
}

/** 光源：从某格朝某方向射出一束单色光（白光源出去也是白光，要棱镜才分色） */
export interface LightSource extends Cell {
  readonly dir: Dir;
  readonly color: Color;
}

/** 目标光斑：要亮成某种颜色。光斑吸光，可接多束并按叠加表合成 */
export interface Target extends Cell {
  readonly color: Color;
}

/** 场上预置、玩家转不动的镜面（做"题目已给一半"用） */
export interface FixedMirror extends Cell {
  readonly orient: MirrorOrient;
}

/** 一关的全部数据。关卡是数据不是代码 —— 生成器直接吐这个结构 */
export interface Level {
  readonly id: string;
  readonly chapter: number;
  readonly title: string;
  readonly grid: { readonly w: number; readonly h: number };
  readonly walls: readonly Cell[];
  readonly sources: readonly LightSource[];
  readonly targets: readonly Target[];
  readonly fixedMirrors: readonly FixedMirror[];
  /** 玩家开局就有的镜片/棱镜/狭缝数量（含冗余），摆放不消耗，只有步数计 */
  readonly budget: {
    readonly mirrors: number;
    readonly prisms: number;
    readonly slits: number;
  };
  /** 求解器算出的最短步数（摆 1 次 = 1 步，转 1 次 = 1 步） */
  readonly par: number;
}

/** 纯数据：方向 -> 单位向量。判定要用，但不含任何规则 */
export const DIR_VECTOR: Readonly<Record<Dir, readonly [number, number]>> = {
  0: [1, 0],
  1: [0, 1],
  2: [-1, 0],
  3: [0, -1],
};

/** 四个方向的枚举顺序，渲染与遍历共用 */
export const DIRS: readonly Dir[] = [0, 1, 2, 3];
