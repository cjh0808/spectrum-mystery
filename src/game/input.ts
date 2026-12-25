/**
 * 单指操作 —— 2026-12-25 锁定：点一下 = 顺时针转 90°，点 4 下回原位。
 *
 * 约束：
 *   - 只有"点"这一种手势（不做拖拽、不做反向按钮、不做单步撤销）
 *   - 命中判定用格子，不用像素距离；手指粗的容错在渲染层用热区解决
 *   - 误点不罚：最大代价是多点两下
 */

/** TODO(评审后实现)：返回一个卸载函数，便于切关时摘掉监听 */
export function attachInput(_canvas: HTMLCanvasElement): () => void {
  throw new Error("TODO: attachInput 未实现（骨架阶段故意留空）");
}
