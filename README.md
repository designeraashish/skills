# Skills For Promo Videos and Motion Design

For designers, founders and marketers who want to turn raw clips into finished promo videos with Claude.

Editing a teaser by hand means hours of cutting, timing and type work for thirty seconds of video. These skills package that editing so you can go from a folder of clips to a finished video in about a minute.

They come out of the videos I make for my own products. When an edit works, I turn it into a skill.

## Install

```bash
npx skills@latest add designeraashish/skills
```

Or, in Claude Code, install it as a plugin:

```
/plugin marketplace add designeraashish/skills
/plugin install aashish@designeraashish
```

Plugin skills are namespaced, so you call them as `/aashish:promo-teaser` or `/aashish:theme-switch-transitions`. Claude still picks them up on its own when your request matches.

promo-teaser needs `ffmpeg` on your PATH and Python 3 with Pillow and numpy (`python3 -m pip install pillow numpy`). theme-switch-transitions needs nothing; its optional check script uses Node 22+ and Chrome.

## Sound (promo-teaser)

The script creates the motion video only. It doesn't add music or sound effects, so you handle those separately.

To make that easy, every render also writes a cue sheet next to the video, `<video>.cues.json`. It lists every cut, wipe, text entrance and transition with its time and frame number:

```json
{"t": 8.289, "frame": 497, "act": "counter", "type": "cut", "note": "hard cut to Deep Blue"}
{"t": 13.2, "frame": 792, "act": "counter", "type": "count_land", "note": "number lands on 160+"}
{"t": 20.35, "frame": 1221, "act": "lens", "type": "lens_open", "note": "lens opens up to fill the frame", "length": 0.65}
```

Hand the video and the cue sheet to your editor, or to another AI tool, and it knows exactly where each sound should land.

## Why use it?

Agents can cut video, but they don't know what a good edit looks like.

Ask for a promo and you usually get a slideshow: clips placed end to end, a crossfade between each one and a title in the middle. Nothing is timed to anything, and the text is either too long or too big.

These skills carry the decisions that make an edit feel designed: how long each cut holds, when the type comes in, how large it is, what moves and what stays still. You bring the clips and a few words. The skill handles the edit.

## Reference

- **[promo-teaser](skills/promo-teaser)** — Turns up to 10 clips or images and a few lines of text into a fast-cut teaser in five acts: strips, a dot-matrix counter, a lens reveal, shuffling cards and an end card. Any size from 16:9 to 9:16, 60fps, 8 to 90 seconds. Motion only, with a cue sheet of every cut for adding sound afterwards.
- **[theme-switch-transitions](skills/theme-switch-transitions)** — Adds an animated light/dark switch to any site or app in one of four styles: a circle from the toggle, a straight wipe, a band of dither dots, or a band of flickering ASCII glyphs. One small file with no dependencies, built on the View Transitions API, with a fade for reduced motion. Works in React, Next.js, Vue, Svelte, Astro or plain HTML.

## Try it

Give Claude your clips and say what you want:

> Make a promo teaser from the clips in ~/Movies/launch, 9:16, counter to 120+ integrations, end on acme.com

Claude writes a small spec, shows you a storyboard, then saves the video to `~/Downloads`.

<img width="480" alt="Storyboard of the five acts of promo-teaser" src="assets/storyboard.png" />

> Make our theme toggle switch to dark mode with the dither transition

Claude finds your toggle, adds the switch, shows you all four styles on a demo page and checks it runs at 60fps.

<img width="800" alt="Dither and ASCII theme switches caught half-way" src="assets/theme-switch.jpg" />

## License

MIT. The bundled Geist fonts are under the SIL Open Font License; see [`OFL.txt`](skills/promo-teaser/assets/fonts/OFL.txt).
