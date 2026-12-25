/** core 的对外出口：只导出游戏与工具真正需要的东西，避免外部到处 import 深层路径 */
export * from "./types.ts";
export * from "./rules.ts";
export * from "./trace.ts";
