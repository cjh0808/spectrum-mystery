/**
 * par 复核器自身的测试 —— 一把"证明别人"的尺子，自己也要有人证明。
 *
 * 两件事：① 它对已知最优的关说"找不到更便宜的解"；
 * ② 它对**故意被改小 par、但解法仍在**的关必须说"有更便宜的解法"（否则这把尺子是哑的）。
 */

import { describe, expect, it } from "vitest";
import { replaySolved, verifyPar } from "../tools/lib/verify.ts";
import { CHAPTERS } from "../src/levels/manifest.ts";
import type { Level } from "../src/core/index.ts";

const ALL = CHAPTERS.flat();
const byId = (id: string): Level => {
  const level = ALL.find((l) => l.id === id);
  if (!level) throw new Error(`no level ${id}`);
  return level;
};

describe("par 独立复核器", () => {
  it("1-1（par 3）找不到更便宜的解", () => {
    const v = verifyPar(byId("1-1"));
    expect(v.truncated).toBe(false);
    expect(v.cheaper).toBe(false);
  });

  it("2-3（par 3）找不到更便宜的解", { timeout: 60_000 }, () => {
    const v = verifyPar(byId("2-3"));
    expect(v.cheaper).toBe(false);
  });

  it("把 1-1 的 par 谎报成 4，尺子必须当场抓到", () => {
    const lying: Level = { ...byId("1-1"), par: 4 };
    const v = verifyPar(lying);
    // par-1 = 3，而真解正好 3 步 → 必须报反例
    expect(v.cheaper).toBe(true);
  });

  it("解法重放得出通关（口径与游戏一致）", () => {
    for (const id of ["1-1", "2-2", "3-3", "5-10"]) {
      expect(replaySolved(byId(id)), id).toBe(true);
    }
  });
});
