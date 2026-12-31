// Photographs a theme switch at exact moments, both ways, times its frames, and tries it with reduced motion. Needs Node 22+ and Chrome.
//
//   node check.mjs --url http://localhost:3000 --click 'button[aria-label*="theme" i]'
//     [--at 0,0.25,0.5,0.75,1] [--size 1440x900] [--dpr 1] [--init '<js run before the page>'] [--out shots]
//
// Chrome: set CHROME_PATH if it isn't in the usual macOS place. Its throwaway profile is removed at the end.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, or) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : or; };
const url = arg('url'), sel = arg('click'), out = arg('out', 'shots'), init = arg('init', '');
if (!url || !sel) { console.error("usage: node check.mjs --url <page> --click '<css selector of the theme button>'"); process.exit(2); }
const at = arg('at', '0,0.25,0.5,0.75,1').split(',').map(Number), [W, H] = arg('size', '1440x900').split('x').map(Number), dpr = Number(arg('dpr', '1'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'shape-switch-')), port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn(process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
let bad = false;
try {
  let tab;
  for (let i = 0; i < 75 && !tab; i++) { await wait(200); tab = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => null); }
  if (!tab) throw new Error("Chrome didn't start. Set CHROME_PATH.");
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0, shot = null, seen = 0; const waiting = new Map(), errors = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) return waiting.get(m.id)?.(m.result ?? m.error);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Page.screencastFrame') { shot = m.params.data; seen++; send('Page.screencastFrameAck', { sessionId: m.params.sessionId }); }
  };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) errors.push(r.exceptionDetails.exception?.description); return r.result?.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, mobile: W < 700 });
  if (init) await send('Page.addScriptToEvaluateOnNewDocument', { source: init });
  await send('Page.navigate', { url }); await wait(2500);

  const press = `document.querySelector(${JSON.stringify(sel)}).click()`;
  if (!(await js(`!!document.querySelector(${JSON.stringify(sel)})`))) throw new Error('Nothing on the page matches ' + sel);
  // The look itself, not a class name, so it works however the site stores its theme
  const look = () => js(`(() => { const r = document.documentElement; return [r.dataset.theme || r.className || '-', getComputedStyle(document.body).backgroundColor, getComputedStyle(r).backgroundColor].join(' ') })()`);
  const find = `document.getAnimations().find((a) => a.effect?.pseudoElement?.includes('(root)') && a.effect.getKeyframes().length > 9)`;
  const over = async () => { for (let i = 0; i < 60; i++) { await wait(100); if (!(await js(`!!document.querySelector('.shape-switch') || document.documentElement.matches('.is-switching, .is-fading')`))) return true; } return false; };

  // Photos: the switch is stopped at each moment, so the pictures are exact. A screen recording is used because screenshots disturb View Transitions
  for (const way of ['there', 'back']) {
    const before = await look();
    await send('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });
    await js(press);
    const ms = await js(`(async () => { for (let i = 0; i < 180; i++) { const a = ${find}; if (a) { a.pause(); window.__a = a; return a.effect.getComputedTiming().duration; } await new Promise(requestAnimationFrame); } return 0; })()`);
    if (!ms) { bad = true; console.log(way, 'NO SWITCH ANIMATION FOUND'); }
    else {
      for (const f of at) { const was = seen; await js(`__a.currentTime = ${Math.min(f, 0.9995) * ms}; new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`); for (let i = 0; i < 12 && seen === was; i++) await wait(50); await wait(120); writeFileSync(join(out, `${way}-${String(Math.round(f * 100)).padStart(3, '0')}.jpg`), Buffer.from(shot, 'base64')); }
      await js('__a.play()');
    }
    const clean = await over(); await send('Page.stopScreencast');
    const after = await look(); if (!clean || after === before) bad = true;
    console.log(`${way}: ${ms} ms, ${before} -> ${after}, ${clean ? 'cleaned up' : 'STILL SWITCHING'}`);
  }

  for (const way of ['there', 'back']) {
    const t = await js(`(async () => { const t = []; let on = true, last = await new Promise(requestAnimationFrame); (function tick(now) { t.push(now - last); last = now; if (on) requestAnimationFrame(tick); })(last);
      const a = performance.now(); ${press}; const click = performance.now() - a; const end = Date.now() + 5000; do await new Promise((r) => setTimeout(r, 30)); while (document.documentElement.matches('.is-switching') && Date.now() < end); on = false;
      const all = t.slice(1).map(Math.round), s = [...all].sort((x, y) => x - y); return [click.toFixed(0), s[s.length >> 1], s[Math.floor(s.length * .9)], s.at(-1), all.map((v, i) => [v, i]).filter(([v]) => v > 20).map(([v, i]) => v + '@' + i).join(' ')]; })()`);
    console.log(`${way} at real speed: click took ${t[0]} ms; frames middle ${t[1]}, 90th ${t[2]}, worst ${t[3]} ms; late frames: ${t[4] || 'none'}`);
    await wait(400);
  }

  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const before = await look(); await js(press); await wait(60);
  const moved = await js(`!!${find} || !!document.querySelector('.shape-switch')`); await over(); const after = await look();
  if (moved || after === before) bad = true;
  console.log(`reduced motion: ${moved ? 'STILL MOVES' : 'plain fade'}, ${before} -> ${after}`);
  if (errors.length) bad = true;
  console.log(errors.length ? 'page errors:\n  ' + errors.join('\n  ') : 'no page errors');
  ws.close();
} finally {
  const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill(); await gone;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(bad ? 1 : 0);
