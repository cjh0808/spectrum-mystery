# tools/ —— Node 侧工具

这些脚本**不进游戏包**，只在开发机上跑：

| 脚本 | 职责 | 现在状态 |
|---|---|---|
| `lib/solver.ts` | 成本有界 Dijkstra 求解器（光束格剪枝）：算 par、验有解、跑第二把尺子 | 已实现（`tests/solver.test.ts` 16 条） |
| `lib/score.ts` | 严格/无视颜色两把尺子打分 + 硬闸拒绝理由 | 已实现（`tests/generate.test.ts` 覆盖） |
| `lib/generate.ts` | 随机游走造合法光路 + 反证 par + 硬闸筛选 + 难度降序 | 已实现（v1 红光/单靶/镜面） |
| `generate.ts` | 根 CLI 骨架（参数解析） | 未实现 |
| `score.ts` | 根 CLI 骨架（`--selftest` 冒烟） | 未实现 |

`lib/` 下的模块由 `tests/generate.test.ts` 直接 import；Node 24 原生剥类型，不需要编译。
它们 import 的是 `src/core/`，和游戏用的是同一份判定代码——这是"自动验证"能成立的前提。
`node tools/score.ts --selftest` 仍是"Node 原生加载 core"的冒烟证据。

## 生成器与打分器（`lib/generate.ts` / `lib/score.ts`）

```ts
import { generateLevel, generateBatch, type GenSpec } from "./lib/generate.ts";
import { scoreLevel } from "./lib/score.ts";

const spec: GenSpec = {
  chapter: 1,
  grid: { w: 5, h: 5 },
  budget: { mirrors: 2, prisms: 0, slits: 0 },
  maxPieces: 2,
  targetCount: 1,          // v1 只支持 1
  wallDensity: 0,           // 0..1，默认 0
  seed: 20261225,           // mulberry32，同种子可复现
};
const level = generateLevel(spec);                 // 过全部硬闸的第一关，失败为 null
const ranked = generateBatch(spec, 6);             // Candidate[]，par 降序、同 par 摆件多者在前；凑不满时返回短数组
scoreLevel(level!);                                // { solvable, par, blindPar, colorShortcut, pieces, steps, targets, beams, truncated, reasons }
```

- 构造：随机游走先造一条合法光路（沿途以 0.55 概率摆转向镜），把红靶放在 `path` 下标 ≥ 2 的无摆件格，
  再按 `wallDensity` 在光路外撒墙；最多重试 200 次。生成器的 `visited` 与 `trace` 同用 `(格, 方向)` 键防环。
- 反证 par：构造代价 `knownCost = Σ(1 + rotation)`，在 `solve(level, { maxCost: knownCost })` 内搜索；
  命中结果即真 par 与 `solution: Move[]`（`par > knownCost` 视为矛盾直接丢弃），
  再要求 `par >= 1`、未截断、`scoreLevel().reasons` 为空。
- 打分口径：严格 `solve(level, { maxCost: 20 })`、无视颜色 `solve(level, { ignoreColor: true, maxCost: 20 })`；
  `colorShortcut = blind 有解 && (strict 无解 || blindPar < par)`；**任一把尺子撞节点上限（`truncated`）即 fail-closed**，
  截断不许当"无解"或"有捷径"。`reasons` 覆盖截断、无解、par=0、颜色捷径、目标未命中 / 颜色不符 / 混色非法、solution 不可重放。
  批量去重按布局指纹（grid/walls/sources/targets/fixed 含 rotation/passColor/budget），不按 id。
  同 par 的第二排序键是**摆件数**（`steps` 恒等于 `par`，不能当键）。
- 实测（`spec` 如上，Windows / Node 24.22.1）：
  - 20 个种子（1000..1019）成功 **20/20**，共 **45.3 ms**（平均 2.3 ms/关）。
  - `generateBatch(spec, 6)` 耗时 **8.1 ms**，`par / 摆件数` 依次为 `4/2, 4/2, 3/1, 3/1, 1/1, 1/1`（wallDensity=0 时）。
  - 扩展抽样（各 20 种子）：`5×5 wallDensity=0.2` 20/20、`6×6 三镜` 20/20（batch 6 用 186.6 ms）、`7×7 三镜墙 0.1` 20/20。
  - `npx vitest run` 全量 **82 条 0.48 s**（其中 `tests/generate.test.ts` 9 条 ~0.15 s），远低于 25 秒红线。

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
- 因此生成器请走「**已知解 → 只需证明没有更便宜的**」：构造出一个 K 步解后，用 `maxCost: K` 搜索；
  首个命中就是真 par（若返回 `null` 说明构造光路与 trace 口径不一致，弃掉）；`par > K` 视为矛盾必弃。
- `truncated` 恒等于 `hitCostLimit || hitNodeLimit`。判「无解是否证出来」只看 **`!solved && !hitNodeLimit`**：
  包括两种情况——`hitCostLimit: true`（≤maxCost 步内已穷尽）与两者皆 false（整个配置空间穷尽，真无解）。
  `hitNodeLimit: true` 时 `solved: false` 不能当"这关无解"用，只能当"没证出来"。
- `solved: true` 时 `truncated / hitCostLimit` 也可能为 `true`（搜索途中剪过更贵的分支），**不影响 par 的最优性**：
  按 cost 升序出队，首个命中就是最小步价；上层切不可把 `truncated` 当作"解不可信"。
- `assumed`（`"strict" | "colorblind"`）跟着 `ignoreColor` 走：上层只许把 `assumed === "strict"` 的 `solved` 当通关（docs/03 §7）。
