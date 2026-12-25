# tools/ —— Node 侧工具

这些脚本**不进游戏包**，只在开发机上跑：

| 脚本 | 职责 | 现在状态 |
|---|---|---|
| `lib/solver.ts` | 成本有界 Dijkstra 求解器（光束格剪枝）：算 par、验有解、跑第二把尺子 | 已实现（`tests/solver.test.ts` 14 条） |
| `generate.ts` | 批量生成候选关卡（随机摆 -> 求 par -> 硬闸筛选） | 未实现 |
| `score.ts` | 按五旋钮 + 三把尺子给关卡打分 | 未实现 |

直接 `node tools/generate.ts` 跑（Node 24 原生剥类型，不需要编译）。
它们 import 的是 `src/core/`，和游戏用的是同一份判定代码——这是"自动验证"能成立的前提。
`node tools/score.ts --selftest` 是"Node 原生加载 core"的冒烟证据。

## 求解器的用法边界（实测数据，别按理想速度估）

```ts
import { solve } from "./lib/solver.ts";
solve(level, { maxCost: 3, ignoreColor: true });
```

- 光束格剪枝：只对当前 trace 光照集合里的格子展开 place / rotate（`src/core/trace.ts` 只在光束踏入某格时查询该格物件，故存在只作用于被照亮格的最优解）。
- 节点数 = 被 trace 过的配置数，实测 **30~70 µs/节点**；默认上限 `maxNodes = 200_000`。
- **无解证明实测**（6×6、2 镜 + 1 棱镜 + 1 狭缝预算的不可解关）：
  `maxCost=3` 约 **917 节点 / 33 ms**（剪枝前 68,177 节点 / 667 ms）；
  `maxCost=4` 约 **4,641 节点 / 79 ms**（剪枝前撞 20 万节点上限 / 3.6 s）。
- 因此生成器请走「**已知解 → 只需证明没有更便宜的**」：构造出一个 K 步解后，用 `maxCost: K - 1` 搜索；
  搜到解就说明真实 par 更小（丢弃或改标 par），搜不到则 par = K 已证。50 关批量生成按这个口径设计。
- `truncated` 恒等于 `hitCostLimit || hitNodeLimit`。判「无解是否证出来」只看 **`!solved && !hitNodeLimit`**：
  包括两种情况——`hitCostLimit: true`（≤maxCost 步内已穷尽）与两者皆 false（整个配置空间穷尽，真无解）。
  `hitNodeLimit: true` 时 `solved: false` 不能当"这关无解"用，只能当"没证出来"。
- `solved: true` 时 `truncated / hitCostLimit` 也可能为 `true`（搜索途中剪过更贵的分支），**不影响 par 的最优性**：
  按 cost 升序出队，首个命中就是最小步价；上层切不可把 `truncated` 当作"解不可信"。
- `assumed`（`"strict" | "colorblind"`）跟着 `ignoreColor` 走：上层只许把 `assumed === "strict"` 的 `solved` 当通关（docs/03 §7）。
