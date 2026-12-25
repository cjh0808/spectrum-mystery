/**
 * core 的对外出口 —— 外部（game / render / tools / tests）一律从这里进，
 * 不要深路径 import，否则"判定只有一份"的纪律会被绕开。
 */
export * from "./types.ts";
export * from "./rules.ts";
export * from "./trace.ts";
export * from "./move.ts";
export * from "./state.ts";
