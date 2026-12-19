// Photographs a theme switch mid-way and times its frames, in headless Chrome. Needs Node 22+ and Chrome.
//
//   node snapshot.mjs --url http://localhost:3000 --click 'button[aria-label*="theme"]' \
//     [--at 0.25,0.5,0.75] [--slow 10] [--size 1440x900] [--dpr 2] [--init '<js run before the page>'] [--out shots]
//
// --at     fractions of the switch to photograph (with the animation slowed --slow times so frames are exact)
// --slow   playback slow-down for the photos; 10 means a 0.8 s switch takes 8 s
// Then it switches back at real speed and prints frame times (median / 90th / max ms; 16.7 is 60 fps).
// Chrome: set CHROME_PATH if it isn't in the usual macOS place.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const url = arg("url"), sel = arg("click");
if (!url || !sel) { console.error("usage: node snapshot.mjs --url <page> --click <css selector of the theme button>"); process.exit(2); }
const at = arg("at", "0.25,0.5,0.75").split(",").map(Number);
const slow = Number(arg("slow", "10"));
const [W, H] = arg("size", "1440x900").split("x").map(Number);
const dpr = Number(arg("dpr", "2"));
const out = arg("out", "shots");
const init = arg("init", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

const chrome = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "tsw-"))}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
let ws;
for (let i = 0; i < 50 && !ws; i++) { await sleep(200); try { ws = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch {} }
if (!ws) { console.error("Chrome didn't start; set CHROME_PATH"); proc.kill(); process.exit(1); }

const sock = new WebSocket(ws);
await new Promise((r) => (sock.onopen = r));
let id = 0; const wait = new Map(); const errors = [];
sock.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const i = ++id; wait.set(i, { ok, no }); sock.send(JSON.stringify({ id: i, method, params, sessionId })); });

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => send(m, p, sessionId);
for (const d of ["Page", "Runtime", "Animation"]) await s(d + ".enable");
await s("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: dpr, mobile: false });
if (init) await s("Page.addScriptToEvaluateOnNewDocument", { source: init });
await s("Page.navigate", { url });
await sleep(3000);
const evalJs = async (expression) => (await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result.value;
const center = async () => evalJs(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const click = async ([x, y]) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await s("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };

const pos = await center();
if (!pos) { console.error("No element matches " + sel); proc.kill(); process.exit(1); }
const theme = () => evalJs(`document.documentElement.dataset.theme || document.documentElement.className`);
const before = await theme();

// Slowed run: photos at each fraction. The duration is measured from the page's own animation.
await s("Animation.setPlaybackRate", { playbackRate: 1 / slow });
const t0 = Date.now();
await click(pos);
await sleep(300);
const ms = await evalJs(`(() => { const a = document.getAnimations().find((a) => a.effect?.pseudoElement?.includes("view-transition-new(root)")); return a ? a.effect.getComputedTiming().duration : 0; })()`);
if (!ms) console.warn("No ::view-transition-new(root) animation found: is the switch using a View Transition?");
for (const f of at) {
  await sleep(Math.max(0, t0 + f * (ms || 400) * slow - Date.now()));
  const shot = await s("Page.captureScreenshot", { format: "jpeg", quality: 80 });
  const file = join(out, `switch-${String(Math.round(f * 100)).padStart(2, "0")}.jpg`);
  writeFileSync(file, Buffer.from(shot.data, "base64"));
  console.log("saved", file);
}
await sleep((ms || 400) * slow + 500);
await s("Animation.setPlaybackRate", { playbackRate: 1 });
const after = await theme();

// Real-speed run back: frame times
const frames = await evalJs(`new Promise((done) => { const t = []; let last = performance.now(), n = 0;
  document.querySelector(${JSON.stringify(sel)}).click();
  const f = (now) => { t.push(now - last); last = now; if (++n < 60) requestAnimationFrame(f); else { t.sort((a, b) => a - b); done([t[30], t[54], t[59]].map((v) => +v.toFixed(1))); } };
  requestAnimationFrame(f); })`);

console.log(`theme: ${before} -> ${after}; switch ${ms} ms`);
console.log(`frames median / 90th / max: ${frames.join(" / ")} ms`);
console.log(errors.length ? "page errors:\n  " + errors.join("\n  ") : "No page errors.");
sock.close(); proc.kill();
