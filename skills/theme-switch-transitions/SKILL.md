---
name: theme-switch-transitions
description: Add an animated light/dark mode switch to any website or web app, in one of four styles - circle (the new theme grows out of the toggle), linear wipe (a straight edge sweeps across), dither (a band of ordered-dither dots in the new colours runs ahead of the edge) or ASCII (a band of flickering text glyphs). Drop-in, dependency-free module built on the View Transitions API, with a reduced-motion fade fallback, a demo page to compare the styles, and a headless-Chrome script that photographs the switch mid-way and times its frames. Use whenever someone asks for a dark mode toggle animation, a theme switch effect, "light to dark transition", a "dither / pixel / retro / ASCII / glitch" theme change, a "circle reveal" or "wipe" when switching themes, or says their theme toggle feels abrupt, flat or boring, in React, Next.js, Vue, Svelte, Astro or plain HTML, even if they never say "view transition".
---

# Theme switch transitions

Four ways to move between light and dark, all from one module, `assets/theme-switch.js`:

| Style | Looks like | Default length |
|---|---|---|
| `circle` | The new theme grows out of the toggle as a circle | 0.4 s |
| `wipe` | A straight edge sweeps across from one side | 0.4 s |
| `dither` | A circle (or wipe) with a band of dither dots in the new page colour running ahead of it, dense at the edge and thinning out | 0.8 s |
| `ascii` | The same band made of text glyphs (`@ % # * + = - : .`) in the new colours, flickering as it moves | 0.8 s |

Dither and ASCII are louder; they need the longer time to read. Circle and wipe are quiet enough for any site.

## How it works (read once)

1. `document.startViewTransition()` snapshots the page; inside its update the theme changes (`apply()`).
2. The new page is revealed through an animated `clip-path` on `::view-transition-new(root)`: `circle()` from the
   toggle, or `inset()` for a wipe. The old snapshot stays underneath, so content never flashes.
3. For dither and ASCII a full-screen canvas is added **inside the update**. It has its own `view-transition-name`,
   so the browser paints it as a separate, live layer above both snapshots. Each frame it reads the reveal's progress
   from the animation and draws the band just ahead of the edge, in colours read from `<body>` **after** `apply()`.
4. Without View Transitions (older browsers) or with `prefers-reduced-motion: reduce`, it does a 0.3 s colour fade.

The module injects the few CSS rules it needs (no default crossfade on the snapshots, no CSS transitions during the
switch). It needs no framework.

## Steps

1. **Find the toggle.** Search for the code that sets the theme: `data-theme`, `classList.toggle("dark")`,
   `setTheme`, `next-themes`, `localStorage.setItem("theme"`. Note how the theme is applied (attribute or class)
   and whether a pre-paint script sets it on load (keep that script as it is).
2. **Copy the module** into the project (`assets/theme-switch.js`, as `.js`, or rename to `.ts` and add types).
3. **Call it from the click handler**, passing the change as `apply`:

   ```js
   import { switchTheme } from "@/lib/theme-switch";
   onClick={(e) => switchTheme({ style: "dither", from: e.currentTarget, apply: () => setTheme(next) })}
   ```

   - **React:** state updates inside `apply` must land before the snapshot is taken: wrap them,
     `apply: () => flushSync(() => setTheme(next))`, and set the attribute or class directly in the same function.
   - **next-themes:** call its `setTheme` inside `flushSync` and also set `document.documentElement.className` /
     `dataset.theme` yourself, since next-themes applies it in an effect.
   - **Vue / Svelte:** `apply: async () => { theme.value = next; await nextTick() }` won't work (apply must be sync):
     set the DOM attribute directly in `apply`, then let the store follow.
   - Keep saving the choice (`localStorage`) inside `apply`, as before.
4. **Pick and tune.** Options: `style`, `from` (element or `{x, y}`; default centre), `shape: "wipe"` to give
   dither/ASCII a straight edge, `wipeFrom: "left" | "right" | "top" | "bottom"`, `duration` (ms), `easing`,
   `band` (px depth of the dotted band; 240 dither, 200 ASCII) and `cell` (px; 4 dither, 12 ASCII). Use the
   project's own motion tokens for duration and easing if it has them. Smaller cells and a wider band look smoother;
   bigger cells look more retro.
5. **Show the options before deciding.** Serve the demo to compare all four quickly:

   ```bash
   cd assets && python3 -m http.server 8731     # then open http://localhost:8731/demo.html?style=dither
   ```

6. **Check it** with the script (step below), then in the real app both ways, light → dark and dark → light.

## Checking

```bash
node scripts/snapshot.mjs --url http://localhost:3000 --click 'button[aria-label*="theme" i]' --at 0.3,0.6 --out shots
```

It slows animations ten times, photographs the switch at the given fractions (exact frames, not luck), then switches
back at real speed and prints frame times. Look at the photos for: the edge starting at the toggle; the band in the
**new** theme's colour; nothing from the page flashing; the header and fixed elements switching with the rest. Frame
times should sit at 16.7 ms (60 fps); the max can be one 33 ms frame at the start. Use `--init` to set storage that
keeps pop-ups away (`--init "localStorage.setItem('seen','1')"`).

## Pitfalls

- **Canvas created outside the update** shows in the old snapshot or not at all. Create it inside the callback.
- **Colours read before `apply()`** paint the band in the old theme. Read them after `transition.ready`.
- **Another `view-transition-name` on the page** with the same name breaks the transition (the browser skips it).
  Names must be unique; the module uses `theme-switch-fx`.
- **Page-wide CSS transitions** on `background-color` make the new snapshot capture half-faded colours. The module
  turns transitions off with `.theme-switching` during the switch; if the site uses `!important` transitions, check.
- **Elements with their own `view-transition-name`** (heroes, shared elements) are animated separately and won't be
  clipped by the reveal. If one sticks out, remove its name during the switch.
- **A pop-up or overlay open** during the switch is captured too; that's fine.
- **Big screens:** dither at 4 px cells draws up to ~150k cells a frame on a 4K screen; it held 60 fps at 1440 px ×2.
  If frames drop on large screens, raise `cell` to 5–6.
- **Don't** make the switch longer than about 1 s, or replay it on page load. It should only run on a click.
