# tools/ —— Node 侧工具

这些脚本**不进游戏包**，只在开发机上跑：

| 脚本 | 职责 | 现在状态 |
|---|---|---|
| `generate.ts` | 批量生成候选关卡（随机摆 -> 求 par -> 硬闸筛选） | 未实现 |
| `score.ts` | 按五旋钮 + 三把尺子给关卡打分 | 未实现 |

直接 `node tools/generate.ts` 跑（Node 24 原生剥类型，不需要编译）。
它们 import 的是 `src/core/`，和游戏用的是同一份判定代码——这是"自动验证"能成立的前提。
`node tools/score.ts --selftest` 是"Node 原生加载 core"的冒烟证据。
