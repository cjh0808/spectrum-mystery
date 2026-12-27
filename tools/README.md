# tools/ —— Node 侧工具

这些脚本**不进游戏包**，只在开发机上跑：

## 50 关生产（本阶段主入口）

```bash
npm run produce
```

- 输入：`tools/lib/intents.ts` 的 `CHAPTER_DEFS`（docs/01 §5 的**唯一源**：par / 镜片 / 棱镜 / 冗余 / 目标数 / 墙密度）+ `tools/produce.ts` 的流水线
- 过程：每关 24 个候选（最多 3 组盐重试；第 2 章起再跑 14 个带颜色硬闸的候选）→ 打分 → 取 par 最贴近意图者；
  第 4 章起**没有墙的候选直接不收**；意图偏差 >1 以非零码退出，不静默落盘
- 输出：`src/levels/levels.generated.ts`（50 关，含 solution 与 par）；验收闸 `tests/levels.test.ts`
- 实测（2026-12-27）：全量 **≈121 s**；50/50 关意图偏差 ≤1；曲线 3.50/3.80/4.00/5.30/6.10；第 4/5 章 10/10 带墙
- **走廊关**（第 4/5 章后半段 11 关，par 6~8）：`Intent.corridor = true` 时改走 `generateCorridor`——
  墙把棋盘挖成单条走廊，光源在走廊头、靶在走廊尾，每个拐角都必须摆镜转向；
  par = 拐角数 + 各拐角镜面朝向代价，外层仍用求解器复核（`tests/levels.test.ts` 的 par-1 不可解）
- 预置装置：`GenSpec.fixedFirstPrism` 把游走的第一片棱镜挪进 `fixedPieces`（第 1 章 1-9 / 1-10），
  走廊关的 `fixedPrism` 把一片棱镜嵌在直行段上（5-10，白→红）；过闸评分只按玩家能摆的件算价——见 docs/04
- 未实现：色叠加靶的多色链（1-9/1-10 已用预置棱镜演示双色）、狭缝玩法（判定层有、工具条本版不开放，docs/04 §6）、双光源

| 脚本 | 职责 | 现在状态 |
|---|---|---|
| `lib/solver.ts` | 成本有界 Dijkstra 求解器（光束格剪枝）：算 par、验有解、跑第二把尺子 | 已实现（`tests/solver.test.ts` 16 条） |
| `lib/score.ts` | 严格/无视颜色两把尺子打分 + 硬闸拒绝理由 | 已实现（`tests/generate.test.ts` 覆盖） |
| `lib/generate.ts` | 随机游走造合法光路 + 反证 par + 硬闸筛选 + 难度降序；走廊关生成器 `generateCorridor` | 已实现（v2：棱镜/狭缝/多目标/区间/墙 + 走廊关）+ v1 行为兼容 |
| `lib/intents.ts` | 50 关设计意图（par/预算/目标数/墙密度）+ 闸开关 | 已实现（生产脚本与测试的唯一源） |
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
  targetCount: 1,          // 1..3
  wallDensity: 0,           // 0..1，默认 0
  seed: 20261225,           // mulberry32，同种子可复现
  // v2 旋钮（全部可选，缺省即 v1 行为）：
  // sourceColors?: Color[]      光源颜色池，默认 ["red"]
  // parRange?: [number, number] 设计意图区间，越界拒收
  // pieceRange?: [number, number] 解里摆件数区间（数 solution 的 place，不数构造件）
  // allowPrisms?: number        棱镜预算内允许摆几个（白光进棱镜才分色）
  // allowSlits?: number         狭缝预算（只放行一种原色）
  // preferExtraColors?: bool    靶优先选非光源色（第 2 章：白进棱镜出绿/蓝）
  // distinctTargetColors?: bool 多目标颜色互不相同
  // requireColorGate?: bool     硬闸：颜色机制放行后（≤ par 步）必须不可解
  //                             （最贵的一把尺子，默认关；第 2~3 章生产脚本必须开或按 score.colorRequired 筛）
};
const level = generateLevel(spec);                 // 过全部硬闸的第一关，失败为 null
const ranked = generateBatch(spec, 6);             // Candidate[]，par 降序、同 par 摆件多者在前；凑不满时返回短数组
scoreLevel(level!);                                // 默认上界 SCORE_MAX_COST=20
scoreLevel(level!, { maxCost: 6 });                // 生成器用已知解代价当上界，棱镜关不炸
scoreLevel(level!, { strict: solveResult });       // 复用已有严格解，别重复跑 Dijkstra
scoreLevel(level!, { blind: false });              // 生成期没开颜色闸时跳过色盲尺子
```

- 构造：随机游走先造一条合法光路（沿途以 0.55 概率摆转向镜、0.18 棱镜、0.18 狭缝），
  **再 `trace` 一遍无靶布局，把光束终止格当靶位**（跳过 `prism/loop/beam-cap`，见 `targetLoci()`），
  最后按 `wallDensity` 在光路外撒墙；最多重试 80 次（`generate.ts` 的 `MAX_ATTEMPTS`）。生成器的 `visited` 与 `trace` 同用 `(格, 方向)` 键防环。
- 反证 par：构造代价 `knownCost = Σ(1 + rotation)`，在 `solve(level, { maxCost: knownCost })` 内搜索；
  命中结果即真 par 与 `solution: Move[]`（`par > knownCost` 视为矛盾直接丢弃），
  再要求 `par >= 1`、未截断、`scoreLevel().reasons` 为空。
- 打分口径：严格 `solve(level, { maxCost })`、无视颜色 `solve(level, { ignoreColor: true, maxCost: par })`
  （上界收到严格解的 par：只回答"能否用 ≤ par 步绕开颜色"，更高价的色盲解不算捷径，见 docs/03 §10.4）；
  `colorTie = blind.solved && blind.par === par`（同价色盲解 = 装饰关）。
  `colorShortcut = blind 有解 && (strict 无解 || blindPar < par)`；**任一把尺子撞节点上限（`truncated`）即 fail-closed**，
  截断不许当"无解"或"有捷径"。`reasons` 覆盖截断、无解、par=0、颜色捷径、目标未命中 / 颜色不符 / 混色非法、solution 不可重放。
  批量去重按布局指纹（grid/walls/sources/targets/fixed 含 rotation/passColor/budget），不按 id；
  生产脚本（`produce.ts`）另外按**解指纹**跨关去重（`JSON.stringify(level.solution)`），
  否则"装饰墙不同、动作序列逐字节相同"的换皮关会漏过去（5-1 与 5-5 曾经如此）。
  同 par 的第二排序键是**摆件数**（`steps` 恒等于 `par`，不能当键）。
- 实测（`spec` 如上，Windows / Node 24.22.1）：
  - 20 个种子（1000..1019）成功 **20/20**，共 **45.3 ms**（平均 2.3 ms/关）。
  - `generateBatch(spec, 6)` 耗时 **8.1 ms**，`par / 摆件数` 依次为 `4/2, 4/2, 3/1, 3/1, 1/1, 1/1`（wallDensity=0 时）。
  - 扩展抽样（各 20 种子）：`5×5 wallDensity=0.2` 20/20、`6×6 三镜` 20/20（batch 6 用 186.6 ms）、`7×7 三镜墙 0.1` 20/20。
- `npx vitest run` 全量 **127 条 ~9 s**（15 个文件；最贵的是 `tests/levels.test.ts` 的颜色闸 ~6 s，
    单文件内部用显式 `timeout` 而不是放宽 vitest 默认值）。早期 12 文件 / 89 条 2.58 s 是 v1 的数字，已过期。
  - v2 抽样（`tests/generate2.test.ts`）：白光+棱镜关 12 种子出 ≥4 关、双目标 ≥2 关、`requireColorGate` ≥2 关，全部重放通关。
- 已知薄弱：狭缝与本契约下的镜面成本打平、且 50 关一次没上场，工具条已下线该按钮（docs/04 §6）。
  - 时间闸（2026-12-25 外部复核后加）：`MAX_ATTEMPTS=80`、反证 `maxNodes=40_000`、单关节点预算 `120_000`、
    色盲尺子 `maxNodes=8_000`；7×7 三靶棱镜关实测中位 ~25 ms、最坏 ~9.6 s（个别种子）。
  - `targetLoci()` 跳过 `prism/slit/loop/beam-cap`，并对空 `segments` 兜底（防 `budget` 束空指针）。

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
