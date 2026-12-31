/* Light and dark, five ways: whirlpool, ring-of-light, tide-pool, petal-haze, plume.

     import { switchTheme, prepareSwitch } from './shape-switch.js';
     prepareSwitch('plume');                                                  // once, when the page is idle
     button.onclick = () => switchTheme({ shape: 'plume', to: 'dark', apply: () => { root.dataset.theme = 'dark'; } });

   Going light the shape opens; going dark the same shape closes again (the whirlpool turns the other way instead).
   The page's real edge is an animated clip-path on the View Transition snapshots. The colours are a canvas drawn live above them.
   No dependencies. Reduced motion, no View Transitions or no WebGL: a plain fade, or an instant change. */

const { PI, abs, atan2, ceil, cos, exp, hypot, log, max, min, pow, round, sin, sqrt } = Math;
const clamp = (x, a, b) => min(b, max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

const GRAIN = 0.035; // how sandy the blur is
const SOFT = 0.13; // how far each side of the colour melts into the page

/* The blurred shapes. `far` says how late each spot is reached (lowest first) and `wide` how broad the colour is there.
   x and y are measured from the middle of the page, in half diagonals; t runs 0 to 1; hold is half the page in the same units.
   Each is written twice, once here for the page's edge and once in GLSL for the colours. Change one, change the other. */
const POOLS = [[-0.62, -0.5, 0.1], [0.7, -0.62, 0.22], [0.1, 0.12, 0], [-0.78, 0.66, 0.3], [0.62, 0.7, 0.12], [-0.05, -0.95, 0.42]]; // x, y, delay

export const SHAPES = {
  whirlpool: { ms: 1000, colors: ['#5b3fd8', '#a98bff', '#ffbdac'] },

  'ring-of-light': {
    ms: 1200,
    colors: ['#2433f5', '#5aa9ff', '#ffbfa8', '#ff5216', '#ffbfa8'],
    far: (x, y) => hypot(x, y - 0.06),
    wide: (x, y) => { y -= 0.06; return 0.4 + 0.6 * pow(0.5 - (0.5 * y) / sqrt(x * x + y * y + 0.05), 1.6); },
    glsl: `
      float far(vec2 p) { return length(p - vec2(0., .06)); }
      float wide(vec2 p) { p.y -= .06; return .4 + .6 * pow(.5 - .5 * p.y / sqrt(dot(p, p) + .05), 1.6); }`,
  },

  'tide-pool': {
    ms: 1300,
    colors: ['#0a4dff', '#12c2dd', '#8df0b2', '#ffd35c', '#12c2dd'],
    drift: 0.32, // the most a spot's `far` can change during the switch, so spots further off than that aren't worked out again
    far: (x, y, t, hold) => {
      const u = x + 0.07 * sin(y * 5 + t * 2.2) + 0.03 * sin(y * 11 - t * 3);
      const v = y + 0.07 * sin(x * 4.4 + 1.7 - t * 2) + 0.03 * sin(x * 9 + t * 2);
      let sum = 0;
      for (const [px, py, late] of POOLS) sum += exp(-(hypot(u - px * hold.x, v - py * hold.y) + late) / 0.1);
      return -0.1 * log(sum);
    },
    wide: () => 0.46,
    glsl: `
      float far(vec2 p) {
        vec2 q = p + vec2(.07 * sin(p.y * 5. + t * 2.2) + .03 * sin(p.y * 11. - t * 3.), .07 * sin(p.x * 4.4 + 1.7 - t * 2.) + .03 * sin(p.x * 9. + t * 2.));
        float s = 0.;
        ${POOLS.map(([x, y, late]) => `s += exp(-(length(q - vec2(${x.toFixed(3)}, ${y.toFixed(3)}) * hold) + ${late.toFixed(3)}) / .1);`).join('\n        ')}
        return -.1 * log(s);
      }
      float wide(vec2 p) { return .46; }`,
  },

  'petal-haze': {
    ms: 1200,
    colors: ['#2f97ff', '#a2c6ff', '#ffb0db', '#ff64a8', '#ffb0db'],
    far: (x, y, t) => { const d = mix(0.6, 0.34, t); return hypot(x, y) / (1 - d + d * pow(0.5 + 0.5 * cos(5 * (atan2(y, x) - 1.5 * t)), 0.8)); },
    wide: () => 0.85,
    glsl: `
      float far(vec2 p) { float d = mix(.6, .34, t); return length(p) / (1. - d + d * pow(.5 + .5 * cos(5. * (atan(p.y, p.x) - 1.5 * t)), .8)); }
      float wide(vec2 p) { return .85; }`,
  },

  plume: {
    ms: 1300,
    colors: ['#c21f3a', '#ff5b2e', '#ffab3d', '#ffe9a8', '#ff5b2e'],
    far: (x, y, t, hold) => {
      y += hold.y * 1.12;
      const r = hypot(x, y), q = atan2(x, y) + 0.75 * r - 0.5 * t;
      return r + smooth(r / 0.7) * (0.3 * cos(q * 11 + 0.6) + 0.16 * cos(q * 6.3 + 2));
    },
    wide: () => 0.7,
    glsl: `
      float far(vec2 p) {
        p.y += hold.y * 1.12;
        float r = length(p), q = atan(p.x, p.y) + .75 * r - .5 * t;
        return r + smoothstep(0., .7, r) * (.3 * cos(q * 11. + .6) + .16 * cos(q * 6.3 + 2.));
      }
      float wide(vec2 p) { return .7; }`,
  },
};

const CSS = `
.shape-switch { position: fixed; inset: 0; z-index: 2147483000; width: 100vw; height: 100vh; margin: 0; pointer-events: none; view-transition-name: shape-switch }
:root.is-switching::view-transition-old(root), :root.is-switching::view-transition-new(root) { animation: none; mix-blend-mode: normal }
:root.is-switching.to-top-new::view-transition-new(root) { clip-path: circle(0) }
:root.is-switching.to-top-old::view-transition-old(root) { z-index: 1 }
:root.is-switching::view-transition-group(shape-switch), :root.is-switching::view-transition-new(shape-switch) { animation: none }
:root.is-switching, :root.is-switching *, :root.is-switching *::before, :root.is-switching *::after, :root.is-fading * { transition: none !important }`;

let busy = false;
let shift = [0, 0]; // on phones the snapshot starts above the page, behind the address bar: measured on the first switch, then remembered

function addStyles() {
  if (document.getElementById('shape-switch-css')) return;
  const tag = document.createElement('style');
  tag.id = 'shape-switch-css';
  tag.textContent = CSS;
  document.head.appendChild(tag);
}

function measure() {
  const w = innerWidth, h = innerHeight, corner = hypot(w, h) / 2;
  return { w, h, corner, hold: { x: w / 2 / corner, y: h / 2 / corner } };
}

// Each shape's page edges are worked out once per page size and direction, then kept
const kept = new Map();
function edgesFor(shape, page, shut, make) {
  const size = [page.w, page.h, ...shift].join(), key = `${shape} ${shut}`, had = kept.get(key);
  if (had?.size === size) return had.edges;
  const edges = make();
  kept.set(key, { size, edges });
  return edges;
}

/* ---------- Whirlpool: five arms on a logarithmic spiral, with clean edges ---------- */

function arms(page, t, way, share, tuck) {
  const ARMS = 5, STEPS = 90, r0 = 0.6, R = page.corner * 1.32, slice = (PI * 2) / ARMS, parts = [];
  for (let a = 0; a < ARMS; a++) {
    const out = [], back = [];
    for (let i = 0; i <= STEPS; i++) {
      const k = i / STEPS, r = r0 * pow(R / r0, k), o = sqrt(pow(R / r0, k - 1));
      const v = 1.03 * smooth(t * 1.7 - (way > 0 ? o : 1 - o) * 0.7);
      const under = tuck ? min(0.05, v, max(0, 1 - v)) : 0; // the innermost colour slides a little under the page's edge, so nothing shows between them
      const base = a * slice + way * t * 1.9 + way * 1.15 * log(R / r);
      const to = base + way * slice * (v + (v >= 1 ? 0 : 0.34 * sin(PI * v)) * share - under);
      out.push([page.w / 2 + cos(base) * r, page.h / 2 + sin(base) * r]);
      back.push([page.w / 2 + cos(to) * r, page.h / 2 + sin(to) * r]);
    }
    parts.push(out.concat(back.reverse()));
  }
  return parts;
}

let flat;
function whirlPainter(page, colors, way) {
  flat ||= document.createElement('canvas');
  const c = flat.getContext('2d'), share = [0, 0.36, 0.7, 1];
  const edges = () => edgesFor('whirlpool', page, way, () => Array.from({ length: 61 }, (_, f) =>
    `polygon(${arms(page, f / 60, way, 0).flat().map(([x, y]) => `${(x + shift[0]).toFixed(1)}px ${(y + shift[1]).toFixed(1)}px`).join(',')})`));
  const trace = (parts) => parts.forEach((part) => { part.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); });
  return {
    canvas: flat,
    edges,
    draw(t) {
      const k = flat.width / page.w;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, flat.width, flat.height);
      if (t == null) return;
      c.setTransform(k, 0, 0, k, 0, 0);
      for (let j = 0; j < 3; j++) {
        c.fillStyle = colors[j];
        c.beginPath();
        trace(arms(page, t, way, share[j], !j));
        trace(arms(page, t, way, share[j + 1]));
        c.fill('evenodd');
      }
    },
  };
}

/* ---------- The four blurred shapes: colour worked out for every pixel, so both sides can melt into the page ---------- */

const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
const fragment = (S) => `
precision highp float;
uniform vec2 size, hold;
uniform float t, edge, scale;
uniform vec3 c0, c1, c2, c3, c4;
${S.glsl}
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y), p = (px - .5 * size) * scale;
  float n = rnd(floor(px)) - .5, f = far(p), w = wide(p), k = n * ${(GRAIN * 2).toFixed(3)};
  float a = edge + w - f + k, b = f - edge + k, u = clamp(a / max(a + b, .001), 0., 1.);
  float s = min(${SOFT.toFixed(3)}, w * .36), o = smoothstep(0., s, a) * smoothstep(0., s, b);
  vec3 c = mix(c0, c1, smoothstep(.0, .3, u));
  c = mix(c, c2, smoothstep(.2, .52, u));
  c = mix(c, c3, smoothstep(.42, .74, u));
  c = mix(c, c4, smoothstep(.74, 1., u));
  c += n * .055;
  gl_FragColor = vec4(clamp(c, 0., 1.) * o, o);
}`;

let soft, gl, programs = {};
function program(shape) {
  if (!soft || gl.isContextLost()) {
    soft = document.createElement('canvas');
    gl = soft.getContext('webgl', { premultipliedAlpha: true, antialias: false });
    programs = {};
    if (!gl) { soft = null; return null; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  if (programs[shape]) return programs[shape];
  const P = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment(SHAPES[shape])]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(`shape-switch, ${shape}:`, gl.getShaderInfoLog(s));
    gl.attachShader(P, s);
  }
  gl.bindAttribLocation(P, 0, 'p');
  gl.linkProgram(P);
  if (!gl.getProgramParameter(P, gl.LINK_STATUS)) return null;
  const at = {};
  for (const name of ['size', 'hold', 't', 'edge', 'scale', 'c0', 'c1', 'c2', 'c3', 'c4']) at[name] = gl.getUniformLocation(P, name);
  return (programs[shape] = { P, at });
}

// A coarse grid over the page: when the first and last spots are reached, and the page's own edge, hidden under the solid middle of the colour
const spans = new Map();
function blurPlan(shape, page) {
  const key = [shape, page.w, page.h].join();
  if (spans.has(key)) return spans.get(key);
  const S = SHAPES[shape], step = max(page.w, page.h) / 76, nx = ceil(page.w / step), ny = ceil(page.h / step), spots = [], seen = [];
  let lo = Infinity, hi = -Infinity, thick = 0;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const sx = ((x + 0.5) * step - page.w / 2) / page.corner, sy = ((y + 0.5) * step - page.h / 2) / page.corner, first = S.far(sx, sy, 0, page.hold);
    spots.push([sx, sy]);
    seen.push(first);
    lo = min(lo, first);
    hi = max(hi, S.far(sx, sy, 1, page.hold));
    thick = max(thick, S.wide(sx, sy));
  }
  const plan = { step, nx, ny, spots, seen, edgeAt: (t) => mix(lo - thick - 0.12, hi + 0.12, mix(t, smooth(t), 0.55)) };
  spans.clear();
  spans.set(key, plan);
  return plan;
}

function blurEdges(shape, page, shut) {
  const S = SHAPES[shape], { step, nx, ny, spots, seen, edgeAt } = blurPlan(shape, page), frames = round((S.ms / 1000) * 60), edges = [];
  // Unrelated paths can't be blended, so each is held until the next one and taken half a frame ahead, in the direction of play
  for (let f = 0; f <= frames; f++) {
    const ahead = min(1, (f + 0.5) / frames), t = shut ? 1 - ahead : ahead, edge = edgeAt(t);
    const reached = (i) => {
      const [x, y] = spots[i], line = edge + S.wide(x, y) / 2;
      return (S.drift && abs(seen[i] - line) > S.drift ? seen[i] : S.far(x, y, t, page.hold)) < line;
    };
    let d = '';
    for (let y = 0; y < ny; y++) for (let x = 0, from = -1; x <= nx; x++) {
      const on = x < nx && reached(y * nx + x);
      if (on && from < 0) from = x;
      if (!on && from >= 0) {
        const left = (from * step + shift[0]).toFixed(1), right = (x * step + shift[0]).toFixed(1);
        d += `M${left} ${(y * step + shift[1]).toFixed(1)}H${right}V${((y + 1) * step + 0.5 + shift[1]).toFixed(1)}H${left}Z`;
        from = -1;
      }
    }
    edges.push(`path("${d || 'M0 0Z'}")`);
  }
  return edges;
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function blurPainter(shape, page, colors, shut) {
  const made = program(shape);
  if (!made) return null;
  const { P, at } = made, paint = colors.map(rgb), { edgeAt } = blurPlan(shape, page);
  return {
    canvas: soft,
    edges: () => edgesFor(shape, page, shut, () => blurEdges(shape, page, shut)),
    draw(t) {
      gl.viewport(0, 0, soft.width, soft.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (t == null) return;
      gl.useProgram(P);
      gl.uniform2f(at.size, soft.width, soft.height);
      gl.uniform2f(at.hold, page.hold.x, page.hold.y);
      gl.uniform1f(at.t, t);
      gl.uniform1f(at.edge, edgeAt(t));
      gl.uniform1f(at.scale, page.w / soft.width / page.corner);
      paint.forEach((c, i) => gl.uniform3f(at['c' + i], ...c));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/* ---------- Playing it ---------- */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function painterFor(shape, page, colors, light) {
  return SHAPES[shape].far ? blurPainter(shape, page, colors, !light) : whirlPainter(page, colors, light ? 1 : -1);
}

function fit(canvas, page) {
  const k = min(devicePixelRatio || 1, 2, sqrt(4.5e6 / (page.w * page.h))), w = round(page.w * k), h = round(page.h * k); // never more than 4.5 million pixels
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

async function fade(apply) {
  if (!document.startViewTransition) { await apply(); return true; }
  const root = document.documentElement;
  busy = true;
  root.classList.add('is-fading');
  try { await document.startViewTransition(apply).finished; } finally { busy = false; root.classList.remove('is-fading'); }
  return true;
}

function check(shape, colors) {
  const S = SHAPES[shape];
  if (!S) throw new Error(`shape-switch: no shape called "${shape}". Use one of: ${Object.keys(SHAPES).join(', ')}`);
  if (colors && (colors.length !== S.colors.length || !colors.every((c) => /^#[\da-f]{6}$/i.test(c)))) throw new Error(`shape-switch: ${shape} takes ${S.colors.length} colours, written like #ff5216`);
  return S;
}

const wanted = new Set();
let later;
function getReady() {
  const page = measure(), jobs = [];
  for (const shape of wanted) for (const light of [true, false]) jobs.push(() => painterFor(shape, page, SHAPES[shape].colors, light)?.edges());
  // One small piece at a time, so the page never waits
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 60));
  const next = () => { if (busy) return; jobs.shift()?.(); if (jobs.length) idle(next); };
  idle(next);
}

/** Works everything out ahead of the first click, in idle moments, and again whenever the window changes size. Call it once, when the page has loaded. */
export function prepareSwitch(shape = 'whirlpool') {
  check(shape);
  if (typeof document === 'undefined' || calm() || !document.startViewTransition) return;
  if (!wanted.size) addEventListener('resize', () => { clearTimeout(later); later = setTimeout(getReady, 400); });
  wanted.add(shape);
  getReady();
}

/** Plays one switch. `apply` changes the theme and must do it at once; `to` is the theme it changes to, 'light' or 'dark'.
    Resolves to true when it is over, or false if another switch was still playing (then nothing changes). */
export async function switchTheme({ shape = 'whirlpool', to, apply, colors, duration }) {
  const S = check(shape, colors);
  if (to !== 'light' && to !== 'dark') throw new Error("shape-switch: say which way it goes, with to: 'light' or to: 'dark'");
  if (busy) return false;
  addStyles();
  if (!document.startViewTransition || calm()) return fade(apply);

  const root = document.documentElement, light = to === 'light', page = measure(), painter = painterFor(shape, page, colors || S.colors, light);
  if (!painter) return fade(apply);
  const shut = Boolean(S.far) && !light, top = shut ? 'old' : 'new', { canvas } = painter;
  let edges = painter.edges(), anim;
  fit(canvas, page);
  canvas.className = 'shape-switch';
  canvas.setAttribute('aria-hidden', 'true');
  painter.draw(null);

  busy = true;
  root.classList.add('is-switching', `to-top-${top}`);
  try {
    const move = document.startViewTransition(() => {
      apply();
      (document.querySelector('dialog[open]') || document.body).appendChild(canvas);
    });
    move.ready.then(() => {
      const place = new DOMMatrix(getComputedStyle(root, '::view-transition-group(shape-switch)').transform);
      if (abs(place.e - shift[0]) > 0.5 || abs(place.f - shift[1]) > 0.5) { shift = [place.e, place.f]; edges = painter.edges(); }
      anim = root.animate(
        edges.map((clipPath) => ({ clipPath, easing: S.far ? 'step-end' : 'linear' })),
        { duration: duration || S.ms, easing: S.far ? 'linear' : 'cubic-bezier(.35, .15, .7, .9)', fill: 'forwards', pseudoElement: `::view-transition-${top}(root)` },
      );
      (function draw() {
        const t = anim.effect.getComputedTiming().progress, over = t == null || anim.playState === 'finished';
        painter.draw(over ? null : shut ? 1 - t : t);
        if (!over) requestAnimationFrame(draw);
      })();
    }).catch(() => {}); // skipped by the browser (a hidden tab, say): the theme has still changed
    await move.finished;
  } finally {
    anim?.cancel(); // a finished animation would stay on the page and hide the old look the next time
    root.classList.remove('is-switching', 'to-top-new', 'to-top-old');
    canvas.remove();
    canvas.width = canvas.height = 1; // give the memory back
    busy = false;
  }
  return true;
}
