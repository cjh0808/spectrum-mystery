/**
 * 手势边界测试 —— 只证明"什么样的一下才算点击"，不证明手感舒服（那要人上手）。
 *
 * 三条边界各来一遍：拖动不算、按住太久不算、pointercancel 之后不残留按下状态。
 * 用假 canvas 记录监听器，直接派发 PointerEvent 形状的普通对象（node 里没有真正的 PointerEvent）。
 */

import { describe, expect, it } from "vitest";
import { attachInput } from "../src/game/input.ts";
import type { Cell } from "../src/core/index.ts";

interface FakeEvent {
  pointerId: number;
  clientX: number;
  clientY: number;
}

function harness(): {
  canvas: HTMLCanvasElement;
  fire: (type: string, event: FakeEvent) => void;
  emits: Cell[];
  attach: (now?: () => number) => void;
} {
  const listeners = new Map<string, (event: FakeEvent) => void>();
  const canvas = {
    addEventListener: (type: string, fn: (event: FakeEvent) => void) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 400, right: 410, bottom: 420 }),
  } as unknown as HTMLCanvasElement;

  const emits: Cell[] = [];
  return {
    canvas,
    emits,
    fire: (type, event) => listeners.get(type)?.(event),
    attach: (now) => {
      attachInput(canvas, {
        // 假坐标系：像素直接当格子（每 40px 一格），只测"有没有把点交上来"
        toCell: (point) => ({ x: Math.floor(point.x / 40), y: Math.floor(point.y / 40) }),
        onTap: (cell) => emits.push(cell),
        now,
      });
    },
  };
}

describe("attachInput", () => {
  it("按下抬起（没移动）算一次点击，坐标按 CSS 相对画布换算", () => {
    const h = harness();
    h.attach();
    h.fire("pointerdown", { pointerId: 1, clientX: 50, clientY: 60 });
    h.fire("pointerup", { pointerId: 1, clientX: 50, clientY: 60 });
    // 相对画布 (-10,-20) 已经出界？不：50-10=40 → x=1，60-20=40 → y=1
    expect(h.emits).toEqual([{ x: 1, y: 1 }]);
  });

  it("移动超过容差算拖动，不触发点击", () => {
    const h = harness();
    h.attach();
    h.fire("pointerdown", { pointerId: 1, clientX: 50, clientY: 60 });
    h.fire("pointerup", { pointerId: 1, clientX: 90, clientY: 60 });
    expect(h.emits).toEqual([]);
  });

  it("按住超过 900ms 的抬手不算点击（防长按误触）", () => {
    const h = harness();
    let clock = 0;
    h.attach(() => clock);
    h.fire("pointerdown", { pointerId: 1, clientX: 50, clientY: 60 });
    clock = 1000;
    h.fire("pointerup", { pointerId: 1, clientX: 50, clientY: 60 });
    expect(h.emits).toEqual([]);
  });

  it("pointercancel 之后不残留按下状态", () => {
    const h = harness();
    h.attach();
    h.fire("pointerdown", { pointerId: 7, clientX: 50, clientY: 60 });
    h.fire("pointercancel", { pointerId: 7, clientX: 50, clientY: 60 });
    h.fire("pointerup", { pointerId: 7, clientX: 50, clientY: 60 });
    expect(h.emits).toEqual([]);
  });

  it("返回的卸载函数会摘掉监听", () => {
    const h = harness();
    let off: (() => void) | undefined;
    off = attachInput(h.canvas, {
      toCell: (point) => ({ x: Math.floor(point.x / 40), y: Math.floor(point.y / 40) }),
      onTap: (cell) => h.emits.push(cell),
    });
    off();
    h.fire("pointerdown", { pointerId: 1, clientX: 50, clientY: 60 });
    h.fire("pointerup", { pointerId: 1, clientX: 50, clientY: 60 });
    expect(h.emits).toEqual([]);
  });
});
