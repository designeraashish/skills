// Light/dark theme switch transitions: circle, linear wipe, dither, ASCII.
// Drop-in, no dependencies. Works in any framework: call switchTheme() from the toggle's click handler.
//
//   import { switchTheme } from "./theme-switch.js";
//   button.onclick = (e) => switchTheme({ apply: () => setTheme(next), from: e.currentTarget, style: "dither" });
//
// How it works: a View Transition snapshots the page, apply() changes the theme, and the new page is revealed
// through a growing clip (a circle from the toggle, or a straight wipe). For "dither" and "ascii" a canvas is
// added inside the update; it has its own view-transition-name, so it is painted live above both snapshots and
// draws a band of dots or glyphs in the new theme's colours just ahead of the edge.

/**
 * @typedef {"circle" | "wipe" | "dither" | "ascii"} SwitchStyle
 * @typedef {"left" | "right" | "top" | "bottom"} WipeFrom
 * @typedef {{
 *   apply: () => void,                 // changes the theme (sync). In React, wrap state updates in flushSync.
 *   style?: SwitchStyle,                // default "circle"
 *   from?: Element | { x: number, y: number }, // circle origin; default the viewport centre
 *   wipeFrom?: WipeFrom,                // for "wipe", and for "dither"/"ascii" when shape is "wipe"; default "left"
 *   shape?: "circle" | "wipe",          // the reveal shape behind dither/ascii; default "circle"
 *   duration?: number,                  // ms; default 400 for circle/wipe, 800 for dither/ascii
 *   easing?: string,                    // CSS easing; default an in-out curve
 *   band?: number,                      // px depth of the dither/ascii band; default 240 / 200
 *   cell?: number,                      // px size of a dither cell / ascii glyph; default 4 / 12
 * }} SwitchOptions
 */

const NAME = "theme-switch-fx";
const IN_OUT = "cubic-bezier(0.65, 0, 0.35, 1)";

// 8×8 Bayer matrix as thresholds in (0, 1): 64 steps, so a dither band thins out smoothly
const BAYER = (() => {
  let m = [0];
  for (let n = 1; n < 8; n *= 2) {
    const prev = m;
    m = [];
    for (let r = 0; r < n * 2; r++)
      for (let c = 0; c < n * 2; c++) m.push(prev[(r % n) * n + (c % n)] * 4 + [0, 2, 3, 1][(r >= n ? 2 : 0) + (c >= n ? 1 : 0)]);
  }
  return m.map((v) => (v + 0.5) / 64);
})();
const RAMP = " .:-=+*#%@";

/** The styles the transition needs, added once. */
function ensureStyles() {
  if (document.getElementById(NAME + "-css")) return;
  const style = document.createElement("style");
  style.id = NAME + "-css";
  style.textContent = `
::view-transition-old(root), ::view-transition-new(root) { animation: none; mix-blend-mode: normal; }
::view-transition-group(${NAME}), ::view-transition-new(${NAME}) { animation: none; }
:root.theme-switching, :root.theme-switching * { transition: none !important; }
:root.theme-fading, :root.theme-fading * { transition: background-color .3s ease, color .3s ease, border-color .3s ease, fill .3s ease !important; }`;
  document.head.appendChild(style);
}

/** @param {SwitchOptions["from"]} from */
function origin(from) {
  if (from && "getBoundingClientRect" in from) {
    const b = from.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }
  return from ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

/**
 * Switches the theme with a transition. Resolves when it has finished.
 * Falls back to a short colour fade without View Transitions or with reduced motion.
 * @param {SwitchOptions} opts
 */
export async function switchTheme(opts) {
  const { apply, style = "circle" } = opts;
  const root = document.documentElement;
  ensureStyles();

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduce) {
    root.classList.add("theme-fading");
    apply();
    setTimeout(() => root.classList.remove("theme-fading"), 350);
    return;
  }

  const fx = style === "dither" || style === "ascii";
  const shape = style === "wipe" ? "wipe" : fx ? (opts.shape ?? "circle") : "circle";
  const wipeFrom = opts.wipeFrom ?? "left";
  const duration = opts.duration ?? (fx ? 800 : 400);
  const easing = opts.easing ?? IN_OUT;
  const band = opts.band ?? (style === "ascii" ? 200 : 240);
  const cell = opts.cell ?? (style === "ascii" ? 12 : 4);
  const { x, y } = origin(opts.from);
  const w = window.innerWidth;
  const h = window.innerHeight;

  // Where the edge ends: far enough that the band has left the screen too
  const extra = fx ? band : 0;
  const end = shape === "circle" ? Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + extra : (wipeFrom === "left" || wipeFrom === "right" ? w : h) + extra;

  /** @type {HTMLCanvasElement | null} */
  let canvas = null;
  root.classList.add("theme-switching");
  const transition = document.startViewTransition(() => {
    apply();
    if (fx) canvas = createCanvas();
  });

  try {
    await transition.ready;
  } catch {
    root.classList.remove("theme-switching");
    canvas?.remove();
    return;
  }

  // Clip keyframes for the new page, from nothing to everything
  const clip = (t) => {
    if (shape === "circle") return `circle(${t}px at ${x}px ${y}px)`;
    const rest = (n) => `${Math.max(0, n)}px`;
    if (wipeFrom === "left") return `inset(0 ${rest(w - t)} 0 0)`;
    if (wipeFrom === "right") return `inset(0 0 0 ${rest(w - t)})`;
    if (wipeFrom === "top") return `inset(0 0 ${rest(h - t)} 0)`;
    return `inset(${rest(h - t)} 0 0 0)`;
  };
  const reveal = root.animate({ clipPath: [clip(0), clip(end)] }, { duration, easing, fill: "forwards", pseudoElement: "::view-transition-new(root)" });

  if (canvas) {
    const fxCanvas = canvas;
    // The new theme's colours, read after apply()
    const page = getComputedStyle(document.body);
    const colors = { bg: page.backgroundColor, fg: page.color };
    // Distance of a point ahead of the edge, in px
    const ahead =
      shape === "circle"
        ? (px, py, edge) => Math.hypot(px - x, py - y) - edge
        : wipeFrom === "left"
          ? (px, _py, edge) => px - edge
          : wipeFrom === "right"
            ? (px, _py, edge) => w - px - edge
            : wipeFrom === "top"
              ? (_px, py, edge) => py - edge
              : (_px, py, edge) => h - py - edge;
    let frame = 0;
    const tick = () => {
      const p = reveal.effect?.getComputedTiming().progress;
      if (p == null || reveal.playState === "finished") return;
      draw(fxCanvas, style, { edge: p * end, band, cell, ahead, ...colors, seed: Math.floor(frame++ / 2) });
      requestAnimationFrame(tick);
    };
    tick();
  }

  await transition.finished.catch(() => {});
  root.classList.remove("theme-switching");
  canvas?.remove();
}

function createCanvas() {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed",
    inset: "0",
    width: "100vw",
    height: "100vh",
    pointerEvents: "none",
    zIndex: "2147483647",
    viewTransitionName: NAME,
  });
  document.body.appendChild(canvas);
  return canvas;
}

/**
 * One frame of the band ahead of the edge.
 * @param {HTMLCanvasElement} canvas
 * @param {"dither" | "ascii"} style
 */
function draw(canvas, style, { edge, band, cell, ahead, bg, fg, seed }) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (style === "ascii") {
    ctx.font = `500 ${cell - 1}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
  }

  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = c * cell + cell / 2;
      const cy = r * cell + cell / 2;
      const d = ahead(cx, cy, edge) / band; // 0 at the edge, 1 at the band's front
      if (d < -0.05 || d >= 1) continue;
      const t = BAYER[(r % 8) * 8 + (c % 8)];
      if (style === "dither") {
        // Dense at the edge, sparse at the front
        if (t <= d) continue;
        ctx.fillStyle = bg;
        ctx.fillRect(c * cell, r * cell, cell, cell);
      } else {
        // A glyph per cell, heavier near the edge, new glyphs every other frame
        const n = ((c * 73856093) ^ (r * 19349663) ^ (seed * 2654435761)) >>> 0;
        const k = 1 - d + ((n % 1000) / 1000 - 0.5) * 0.35;
        if (k <= 0.12 || t > k + 0.25) continue;
        ctx.fillStyle = bg;
        ctx.fillRect(c * cell, r * cell, cell, cell);
        ctx.fillStyle = fg;
        ctx.fillText(RAMP[Math.min(RAMP.length - 1, Math.max(1, Math.floor(k * RAMP.length)))], cx, cy + 0.5);
      }
    }
  }
}
