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

Plugin skills are namespaced, so you call them as `/aashish:promo-teaser`. Claude still picks them up on its own when your request matches.

The skills need `ffmpeg` on your PATH and Python 3 with Pillow and numpy (`python3 -m pip install pillow numpy`).

## What it doesn't do

The script creates the motion video only. It doesn't add music or sound effects, so you handle those separately in your editor.

## Why use it?

Agents can cut video, but they don't know what a good edit looks like.

Ask for a promo and you usually get a slideshow: clips placed end to end, a crossfade between each one and a title in the middle. Nothing is timed to anything, and the text is either too long or too big.

These skills carry the decisions that make an edit feel designed: how long each cut holds, when the type comes in, how large it is, what moves and what stays still. You bring the clips and a few words. The skill handles the edit.

## Reference

- **[promo-teaser](skills/promo-teaser)** — Turns up to 10 clips or images and a few lines of text into a fast-cut teaser in five acts: strips, a dot-matrix counter, a lens reveal, shuffling cards and an end card. Any size from 16:9 to 9:16, 60fps, 8 to 90 seconds.

## Try it

Give Claude your clips and say what you want:

> Make a promo teaser from the clips in ~/Movies/launch, 9:16, counter to 120+ integrations, end on acme.com

Claude writes a small spec, shows you a storyboard, then saves the video to `~/Downloads`.

<img width="480" alt="Storyboard of the five acts of promo-teaser" src="assets/storyboard.png" />

## License

MIT. The bundled Geist fonts are under the SIL Open Font License; see [`OFL.txt`](skills/promo-teaser/assets/fonts/OFL.txt).
