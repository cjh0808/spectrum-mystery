/**
 * 纯度测试 —— 机械保证「src/core 不碰浏览器、不碰 Node」，而不是靠下一个人自觉。
 *
 * 没有 tsconfig.core.json 之前，core 里写一句 `document.title` 也能 typecheck 通过；
 * 这条测试是那份"纯净"廉价的守门人：一旦 core 依赖宿主环境，直接红。
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CORE_DIR = join(process.cwd(), "src", "core");

/** 去掉注释再扫描：允许文档里讲"不碰 DOM"，只禁真代码 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

const FORBIDDEN: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: "document", pattern: /\bdocument\b/ },
  { name: "window", pattern: /\bwindow\b/ },
  { name: "globalThis", pattern: /\bglobalThis\b/ },
  { name: "process", pattern: /\bprocess\b/ },
  { name: "localStorage", pattern: /\blocalStorage\b/ },
  { name: "fetch", pattern: /\bfetch\b/ },
  { name: "navigator", pattern: /\bnavigator\b/ },
  { name: "require", pattern: /\brequire\s*\(/ },
  { name: "node: 内置模块", pattern: /from\s+"node:/ },
  { name: "第三方包", pattern: /from\s+"[^".]/ },
];

describe("src/core 的纯净性", () => {
  const files = readdirSync(CORE_DIR).filter((f) => f.endsWith(".ts"));

  it("core 里至少有几个文件（防止路径写错导致空跑）", () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it("没有浏览器全局、没有 Node 内置、没有第三方依赖", () => {
    const violations: string[] = [];
    for (const file of files) {
      const code = stripComments(readFileSync(join(CORE_DIR, file), "utf8"));
      for (const rule of FORBIDDEN) {
        if (rule.pattern.test(code)) violations.push(`${file} 出现了 ${rule.name}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("core 内部只用相对路径 + 显式 .ts 扩展名（Node 原生剥类型也认得）", () => {
    const bad: string[] = [];
    for (const file of files) {
      const code = stripComments(readFileSync(join(CORE_DIR, file), "utf8"));
      for (const m of code.matchAll(/from\s+"(\.[^"]+)"/g)) {
        if (!m[1].endsWith(".ts")) bad.push(`${file} -> ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
