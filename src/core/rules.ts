/**
 * 规则表与纯规则函数 —— 判定的"事实来源"。全部为纯函数，可在 Node 里裸跑。
 * 任何一条改动都要：①升 RULESET_VERSION ②同步 docs/03_判定契约.md ③重算全部关卡 par。
 */

import {
  DIR_VECTOR,
  MIRROR_ORDER,
  type Color,
  type Dir,
  type MirrorOrient,
  type PrimaryColor,
  type Rotation,
} from "./types.ts";

/** 规则版本号：par / 生成器自检都绑定它 */
export const RULESET_VERSION = "2026-12-25.1";

/** 单束光最多反射次数，超限该束作废 */
export const MAX_BOUNCES = 24;
/** 场上最多同时存在的光束数（棱镜分叉是 3^n，必须封顶） */
export const MAX_BEAMS = 64;
/** 单次 trace 的步进预算，超限按"预算耗尽"结束该束 */
export const TRACE_STEPS = 4096;

/** 顺时针转 90° */
export function rotateCW(rotation: Rotation): Rotation {
  return ((rotation + 1) % 4) as Rotation;
}

/** 旋转档位 → 字符朝向 */
export function orientOf(rotation: Rotation): MirrorOrient {
  const o = MIRROR_ORDER[rotation];
  if (o === undefined) throw new Error(`非法的镜面档位: ${String(rotation)}`);
  return o;
}

/** 字符朝向 → 旋转档位 */
export function rotationOf(orient: MirrorOrient): Rotation {
  const i = MIRROR_ORDER.indexOf(orient);
  if (i < 0) throw new Error(`非法的镜面朝向: ${String(orient)}`);
  return i as Rotation;
}

/**
 * 反射表。返回新方向；`null` 预留给将来的吸收类元件（本期反射永不吸收）。
 *
 * 几何前提（拍板：格心 → 格心）：
 *   "/"  东↔北、南↔西      —— 屏幕上看是从左下到右上的斜线
 *   "\"  东↔南、西↔北
 *   "—"  北↔南；东西向光束与镜面平行，**穿过不改变方向**
 *   "|"  东↔西；南北向光束与镜面平行，**穿过不改变方向**
 */
const REFLECT: Readonly<Record<MirrorOrient, Readonly<Record<Dir, Dir>>>> = {
  "/": { 0: 3, 1: 2, 2: 1, 3: 0 },
  "\\": { 0: 1, 1: 0, 2: 3, 3: 2 },
  "—": { 0: 0, 1: 3, 2: 2, 3: 1 },
  "|": { 0: 2, 1: 1, 2: 0, 3: 3 },
};

export function reflect(dir: Dir, orient: MirrorOrient): Dir | null {
  return REFLECT[orient][dir];
}

/** 狭缝"点一下"的颜色轮换：红→绿→蓝→红 */
export function nextSlitColor(color: PrimaryColor): PrimaryColor {
  return color === "red" ? "green" : color === "green" ? "blue" : "red";
}

/**
 * 叠色表。键按字母序拼，避免两种写法。
 * 契约（见 docs/03_判定契约.md）：
 *   - 空数组 / 含非原色输入 / 重复原色去重后仍非法 → null（视为"不匹配"）
 *   - 单色 → 自身；两色 → 黄/洋红/青；三色 → 白
 */
const MIX: Readonly<Record<string, Color>> = {
  blue: "blue",
  green: "green",
  red: "red",
  "blue+green": "cyan",
  "blue+red": "magenta",
  "green+red": "yellow",
  "blue+green+red": "white",
};

export function mixColors(colors: readonly Color[]): Color | null {
  if (colors.length === 0) return null;
  const primaries = new Set<PrimaryColor>();
  for (const c of colors) {
    if (c !== "red" && c !== "green" && c !== "blue") return null;
    primaries.add(c);
  }
  const key = [...primaries].sort().join("+");
  return MIX[key] ?? null;
}

/** 方向向量（只读，供渲染与调试用） */
export function dirVector(dir: Dir): readonly [number, number] {
  return DIR_VECTOR[dir];
}
