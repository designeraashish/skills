# Skills

Skills for making promo videos and motion design with Claude.

## promo-teaser

Turns up to 10 clips or images and a few lines of text into a fast-cut promo teaser (MP4, 60fps).

![Storyboard of the five acts](assets/storyboard.png)

The edit runs in five acts:

| Act | What happens | Your text |
|---|---|---|
| Strips | A different clip in each vertical strip, swapping in staggered wipes | One line, bottom left |
| Counter | Hard cuts under a big dot-matrix number that counts up | The figure, a suffix and a unit: `160+ effects` |
| Lens | A round lens drifts over one clip showing another, then opens to fill the frame | One line, top left |
| Cards | Clips as rounded cards shuffling on a dark background | One word above, one below |
| End | Logo, URL and tagline | All optional |

- Sizes: 16:9, 3:2, 1:1, 4:5, 9:16
- Length: 8 to 90 seconds (30 by default)
- A 30-second 1080p60 render takes about a minute
- Optional music track, your own accent colour, your own logo

## Install

**Claude Code plugin**

```
/plugin marketplace add designeraashish/skills
/plugin install designeraashish-skills@designeraashish
```

**Skills CLI**

```bash
npx skills add designeraashish/skills
```

**By hand**

```bash
git clone https://github.com/designeraashish/skills.git
cp -R skills/skills/promo-teaser ~/.claude/skills/
```

## Requirements

- `ffmpeg` on your PATH
- Python 3 with Pillow and numpy: `python3 -m pip install pillow numpy`

## Use

Give Claude your clips and say what you want:

> Make a promo teaser from the clips in ~/Movies/launch, 9:16, counter to 120+ integrations, end on acme.com

Claude writes a small spec, shows you a storyboard, then renders the video to `~/Downloads`.

You can also run the script yourself:

```bash
python3 skills/promo-teaser/scripts/make_teaser.py spec.json --storyboard board.png
python3 skills/promo-teaser/scripts/make_teaser.py spec.json
```

See [`skills/promo-teaser/SKILL.md`](skills/promo-teaser/SKILL.md) for the spec format and [`assets/example-spec.json`](skills/promo-teaser/assets/example-spec.json) for a starting point.

## License

MIT. The bundled Geist fonts are under the SIL Open Font License; see [`OFL.txt`](skills/promo-teaser/assets/fonts/OFL.txt).
