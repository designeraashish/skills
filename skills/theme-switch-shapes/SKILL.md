---
name: theme-switch-shapes
description: Add an animated light/dark mode switch where a colourful shape crosses the page and leaves the new theme behind it. Five shapes in one drop-in module - whirlpool (five arms spiral out from the middle), ring of light (a glowing eclipse ring opens), tide pool (pools of colour open and run together), petal haze (five hazy petals turn as they open) and plume (feathers of colour sweep down from the top). Going dark plays the shape in reverse. No dependencies, works in React, Next.js, Vue, Svelte, Astro or plain HTML, plain fade for reduced motion. Use whenever someone names one of these shapes, wants the Made for Screens theme switch, or asks for a colourful, blurred, gradient, glowing, swirling, organic or "wow" light to dark transition. For a quiet circle or wipe, or dither and ASCII styles, use theme-switch-transitions.
---

# Theme switch shapes

Five ways to move between light and dark, all in one file: `assets/shape-switch.js`.

| `shape` | Looks like | Length | Colours |
|---|---|---|---|
| `whirlpool` | Five arms turn in from the middle, clean edges | 1.0 s | violet, lilac, peach (3) |
| `ring-of-light` | A glowing ring opens like an eclipse, then closes | 1.2 s | blue, peach, orange (5) |
| `tide-pool` | Pools of colour open all over the page and run together | 1.3 s | blue, teal, mint, yellow (5) |
| `petal-haze` | Five hazy petals turn as they open, and fold back in | 1.2 s | sky, pale blue, pinks (5) |
| `plume` | Feathers of colour sweep down from the top, then draw back up | 1.3 s | crimson, orange, amber, cream (5) |

Going light the shape opens. Going dark the same shape closes, except the whirlpool, which opens again turning the other way.

**Use the shape the person named.** If they named none, show them the demo and let them pick. Install one shape, not a
random one each time, unless they ask for that.

## Steps

1. **Find the toggle.** Search for `data-theme`, `classList.toggle("dark")`, `setTheme`, `next-themes`,
   `localStorage.setItem("theme"`. Note how the theme is applied, and leave any script that sets it on load alone.
2. **Copy `assets/shape-switch.js`** into the project.
3. **Call it from the click handler:**

   ```js
   import { switchTheme, prepareSwitch } from './shape-switch.js';

   prepareSwitch('plume'); // once, after the page has loaded, so the first click starts at once

   button.onclick = () => {
     const to = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
     switchTheme({
       shape: 'plume',
       to,
       apply: () => { document.documentElement.dataset.theme = to; localStorage.setItem('theme', to); },
     });
   };
   ```

   `apply` must change the page **at once**, before it returns:
   - **React, Next.js:** `prepareSwitch` goes in a `useEffect`. In `apply`, wrap state in `flushSync(() => setTheme(to))`
     from `react-dom`, and set the attribute or class on `<html>` yourself in the same function.
   - **next-themes:** it changes `<html>` in an effect, so set the same class or attribute yourself in `apply` as well.
   - **Vue, Svelte:** set the attribute or class on `<html>` directly in `apply`, then update the store.
   - **"System" setting:** pass the theme it works out to as `to`. If the look doesn't change, skip the animation.
4. **Check it** both ways with the script below, then look at it in the real app.

## Options

| Option | What it does |
|---|---|
| `shape` | One of the five names above. Default `whirlpool` |
| `to` | `'light'` or `'dark'`, the theme it changes to. Required |
| `apply` | The function that changes the theme. Required |
| `colors` | Your own colours, written `#rrggbb`: 3 for the whirlpool, 5 for the others |
| `duration` | Milliseconds. Stay between 900 and 1400: faster and the shape can't be read, slower and it gets in the way |

For the four blurred shapes the first colour is the outside of the band and the last is the inside. Neighbours blend, so
put colours next to each other that mix cleanly (blue to teal, not blue to orange) with a pale one between strong ones.
Avoid a colour close to either page background: the band would look like it has a hole.

`switchTheme` returns a promise: `true` when it is over, `false` if another switch was still playing, in which case
nothing changed. Clicks during a switch are ignored on purpose.

## See all five

```bash
cd assets && python3 -m http.server 8731
```

Then open `http://localhost:8731/demo.html` (add `?shape=plume` to start on one). It needs the server; opening the file
with a double click won't load the module.

## Checking

```bash
node scripts/check.mjs --url http://localhost:3000 --click 'button[aria-label*="theme" i]' --out shots
```

It stops the switch at exact moments and photographs it both ways, times the frames at real speed, then repeats it with
reduced motion. It exits with an error if the theme didn't change, something was left behind or the page logged an error.
Try `--size 390x844` for a phone, and `--init "localStorage.setItem('seen','1')"` to keep pop-ups away.

In the photos: no hard line between light and dark beside the colour, nothing from the page flashing, header and page
changing together, and the first and last pictures with no colour left on them. Frames should sit at 17 ms. One or two
late ones at the start are the browser photographing the page; if a run looks bad, run it again before changing anything,
since a busy computer does the same.

## How it works

- `document.startViewTransition()` photographs the page, the theme changes inside it, and an animated `clip-path` on
  `::view-transition-new(root)` (going light) or `::view-transition-old(root)` (going dark) uncovers the new look.
- The colour is a canvas added **inside** the update with its own `view-transition-name`, so it is drawn live above both
  photographs. The whirlpool is drawn in 2D; the others are a small WebGL shader with grain in the blur.
- In the blurred shapes, the page's edge is coarse and hides under the solid middle of the colour. Each shape's `far` and
  `wide` exist twice, in JavaScript and GLSL. **Change one and you must change the other**, or the hard edge shows.

## Pitfalls

- **Nothing seems to happen, then it jumps:** `apply` changed the theme later (an effect, a timer, an `await`).
- **Another part of the page sticks out of the shape:** it has its own `view-transition-name`. Remove it during the
  switch: `:root.is-switching .that-thing { view-transition-name: none }`.
- **The colour is offset or cut:** `<body>` has a `transform`, `filter` or `contain`, which traps fixed elements. Move that
  style to an inner wrapper.
- **It fades instead:** reduced motion is on, WebGL is off, or the browser has no View Transitions. That is intended.
- **A strict content security policy** may block the small `<style>` tag the module adds. Copy its `CSS` text into the
  site's stylesheet and give any element there the id `shape-switch-css`, so the module skips its own.
- **Don't** play it on page load or when the system theme changes by itself. It belongs to a click.
