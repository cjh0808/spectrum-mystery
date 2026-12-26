/**
 * 浏览器入口 —— 只做三件事：把 DOM 接上玩法控制层、把状态画出来、切关。
 *
 * 判定不在这里（core），点击语义不在这里（game/play.ts），
 * 这里出现的每个 if 都只能是"怎么显示"，不能是"算不算通关"。
 */

import { type PieceKind } from "./core/index.ts";
import { attachInput } from "./game/input.ts";
import { KIND_NAME, PLAY_KINDS, restart, select, start, tap, view, type Play } from "./game/play.ts";
import { CHAPTERS } from "./levels/manifest.ts";
import { createViewport, drawScene } from "./render/canvas.ts";

function el<T extends Element>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (node === null) throw new Error(`${selector} 不存在，index.html 被改坏了`);
  return node;
}

const canvas = el<HTMLCanvasElement>("#stage");
const levelLabel = el<HTMLElement>("#level");
const stepsLabel = el<HTMLElement>("#steps");
const noticeLabel = el<HTMLElement>("#notice");
const kindButtons = [...document.querySelectorAll<HTMLButtonElement>("button[data-kind]")];

const ALL_LEVELS = CHAPTERS.flat();
if (ALL_LEVELS.length === 0) throw new Error("50 关还没产出：先跑 `npm run produce`");

let index = 0;
let play: Play = start(ALL_LEVELS[index]!);
let viewport = createViewport(canvas, ALL_LEVELS[index]!);

function render(): void {
  const level = play.level;
  const lastTrace = play.state.lastTrace;
  drawScene(viewport, level, {
    pieces: play.state.pieces,
    beams: lastTrace === null ? [] : lastTrace.beams,
  });

  const v = view(play);
  levelLabel.textContent = `${level.title} · ${level.grid.w}×${level.grid.h}`;
  stepsLabel.textContent = `${v.steps} 步 / par ${v.par}`;

  for (const button of kindButtons) {
    const kind = button.dataset.kind as PieceKind;
    const left = v.remaining[kind];
    button.classList.toggle("on", kind === play.kind);
    button.disabled = left <= 0;
    const badge = button.querySelector<HTMLElement>(".left");
    if (badge !== null) badge.textContent = `×${left}`;
  }

  if (v.solved) {
    noticeLabel.className = "good";
    noticeLabel.textContent = v.optimal
      ? `通关 · ${v.steps} 步 = par，最优解`
      : `通关 · ${v.steps} 步（par ${v.par}，还能少 ${v.steps - v.par} 步）`;
  } else if (play.notice !== null) {
    noticeLabel.className = "warn";
    noticeLabel.textContent = play.notice;
  } else {
    noticeLabel.className = "";
    noticeLabel.textContent =
      play.kind === "prism"
        ? "棱镜：点空格摆一件（不可转），点已摆的棱镜收回"
        : `${KIND_NAME[play.kind]}：点空格摆一件，点已有件转一下，同格连点两下回收`;
  }
}

function load(next: number): void {
  index = (next + ALL_LEVELS.length) % ALL_LEVELS.length;
  const level = ALL_LEVELS[index]!;
  play = start(level, play.kind);
  viewport = createViewport(canvas, level);
  render();
}

attachInput(canvas, {
  toCell: (point) => viewport.toCell(point),
  onTap: (cell) => {
    play = tap(play, cell, performance.now());
    render();
  },
});

for (const button of kindButtons) {
  button.addEventListener("click", () => {
    play = select(play, button.dataset.kind as PieceKind);
    render();
  });
}

el<HTMLButtonElement>("#reset").addEventListener("click", () => {
  play = restart(play);
  render();
});
el<HTMLButtonElement>("#prev").addEventListener("click", () => load(index - 1));
el<HTMLButtonElement>("#next").addEventListener("click", () => load(index + 1));

/** 桌面演示用：方向键切关、1/2 选件、R 重置 */
globalThis.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") load(index - 1);
  else if (event.key === "ArrowRight") load(index + 1);
  else if (event.key.toLowerCase() === "r") play = restart(play);
  else if (PLAY_KINDS.some((kind, i) => event.key === String(i + 1) && kind !== undefined)) {
    const picked = PLAY_KINDS[Number(event.key) - 1];
    if (picked !== undefined) play = select(play, picked);
  } else return;
  render();
});

// 转屏 / 拖窗口时重算视口
globalThis.addEventListener("resize", () => {
  viewport.resize();
  render();
});

render();
