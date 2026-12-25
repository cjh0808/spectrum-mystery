/**
 * 入口纪律测试 —— "判定只有一份"不能靠自觉。
 *
 * core 之外只允许从 `core/index.ts` 进；一旦有人深路径 import，
 * 将来挪文件/换实现就会漏改，50 关的自动验证也跟着失真。
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

const DEEP = /from\s+["'][^"']*\/core\/(types|rules|move|state|trace)\.ts["']/;

describe("core 入口纪律", () => {
  it("core 之外没有深路径 import", () => {
    const files = [...walk(join(ROOT, "src")), ...walk(join(ROOT, "tests")), ...walk(join(ROOT, "tools"))];
    const bad = files.filter((f) => {
      if (f.replace(/\\/g, "/").includes("/src/core/")) return false; // core 内部互相引用允许
      return DEEP.test(readFileSync(f, "utf8"));
    });
    expect(bad.map((f) => relative(ROOT, f))).toEqual([]);
  });
});
