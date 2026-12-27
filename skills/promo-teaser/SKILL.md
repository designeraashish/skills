---
name: promo-teaser
description: Make a fast-cut promotional teaser video (MP4, 60fps) from 1 to 10 of the user's own clips or images plus a few short lines of text. The edit runs in five acts - vertical strips with a different clip in each, hard cuts under a big dot-matrix counter that counts up to a number, a drifting round lens showing one clip inside another, a stack of shuffling cards between two words, and an end card with logo, URL and tagline. The output is motion only, with no music or sound effects added, and a cue sheet (.cues.json) listing every cut and transition with its time and frame is saved beside the video so sound can be added afterwards. Use this whenever someone supplies video clips, screen recordings or images and asks for a promo, teaser, launch video, hype reel, product trailer, sizzle reel, feature montage in any size (16:9, 3:2, 1:1, 4:5, 9:16), even if they never say "teaser".
---

# Promo teaser

One script turns clips and a few words into a finished teaser. The look: full-bleed footage, hard cuts, small white type, one giant pixel number, a dark end card.

```bash
python3 ~/.claude/skills/promo-teaser/scripts/make_teaser.py spec.json --storyboard board.png   # ~10 s
python3 ~/.claude/skills/promo-teaser/scripts/make_teaser.py spec.json                          # ~1 min for 30 s at 1080p60
```

The script makes the motion video only. It does not add music or sound effects; the user handles sound separately. To make that possible, every render writes a cue sheet beside the video, `<video>.cues.json`: each cut, wipe, text entrance and transition with its time in seconds (`t`), `frame`, `act`, `type`, a plain `note` and, for moves that take time, a `length`. Cue types: `act_start`, `strip_wipe`, `strip_expand`, `cut`, `inset_cut`, `count_start`, `count_land`, `text_in`, `lens_in`, `lens_switch`, `lens_open`, `cards_in`, `card_shuffle`, `fade_out`, `end_in`.

It needs `ffmpeg` on PATH and Python with Pillow and numpy (`python3 -m pip install pillow numpy` if the import fails).

## The five acts

| Act | What happens | Text it shows |
|---|---|---|
| `strips` | 3 to 6 vertical strips, a different clip in each, swapping in staggered wipes. One strip widens to fill the frame. | `text.strips`, bottom left, typed on |
| `counter` | Hard cuts between clips, quick in the middle, with each clip's label top left. A dot-matrix number counts up and lands on the figure. | `text.counter`: the number, a suffix and a unit word |
| `lens` | One clip full-bleed. A round lens drifts over it showing another clip, swaps once, then opens to fill the frame. | `text.lens`, top left |
| `cards` | Clips as rounded cards shuffling on a dark background. | `text.cards`: one word above, one below |
| `end` | Logo, name or URL, tagline on the dark background. | `text.end` |

Acts share the 30 seconds roughly 7 / 8 / 6 / 6 / 3. Leave an act out of `acts` and the others stretch to fill the time.

## Workflow

1. **Collect the inputs.** Clips (1 to 10, video or image), the text, the size and where it will be posted. If the user gave clips but no text, propose the lines yourself and show them before rendering. Ask only for what you cannot sensibly choose: the counter figure and the end-card URL are the usual gaps.
2. **Look at the clips** when you can (pull a frame with ffmpeg and read it) so labels and clip order make sense. Put the strongest clip first: it opens the video.
3. **Write the spec** as a JSON file in the scratchpad or project folder (format below).
4. **Storyboard first.** Run with `--storyboard`, open the PNG with Read and check: is any text clipped or too long, does every act show the clips you expect, is white text readable over the footage. Show the storyboard to the user when the text or clip order is a judgment call.
5. **Render** without flags. Use `--draft` (half size, 30fps, about 15 s) when the user wants to judge timing before the final.
6. **Report** the saved path. The default is `~/Downloads/<name> <size> <secs>s <date>.mp4`. Report the cue sheet path too, and tell the user the video is motion only: music and sound effects are not added, and the cue sheet is what they (or another tool) use to place them.

## Spec

```json
{
  "name": "Acme launch teaser",
  "size": "16:9",
  "duration": 30,
  "accent": "#ff4a2e",
  "clips": [
    {"path": "~/Movies/dashboard.mp4", "label": "Dashboard"},
    {"path": "~/Movies/editor.mov", "label": "Editor"},
    {"path": "~/Pictures/hero.png", "label": "Themes"}
  ],
  "text": {
    "strips": "One workspace.",
    "counter": {"to": 120, "suffix": "+", "unit": "integrations"},
    "lens": "Every view, live.",
    "cards": ["Build.", "Ship."],
    "end": {"title": "acme.com", "tagline": "Planning for teams that ship", "logo": "~/acme-logo.png"}
  }
}
```

| Field | Notes |
|---|---|
| `size` | `16:9` (1920x1080), `3:2`, `1:1`, `4:5`, `9:16`. Clips are cover-cropped to it, so check that the subject survives the crop in the storyboard. |
| `duration` | Seconds, 8 to 90. 30 is the tested default; 15 to 20 works for social. |
| `fps` | 60 by default. |
| `accent` | Hex colour for the glow on the dark background and the duotone look. Use the brand's colour. |
| `clips[].path` | Video (anything ffmpeg reads) or image. Relative paths resolve from the spec file. Short clips loop. |
| `clips[].label` | Optional name, shown small in the counter, lens and cards acts. One to three words. |
| `text.counter` | `to` is the figure the count lands on, `suffix` is added when it lands (`+`, `%`, `k`), `unit` is the word typed beside it. Without `to` there is no number and `unit` shows as a plain line. `"style": "frames"` swaps the full-screen cuts for one clip in grey with two crosshair-framed insets cutting over it. |
| `text.end` | `title`, `tagline`, `logo` (PNG with transparency, shown 64px tall). All optional. |
| `acts` | Order and choice of acts, default `["strips","counter","lens","cards","end"]`. |
| `looks` | With fewer than 4 clips the script reuses each clip in altered versions (mono, pixel, duotone, invert, threshold) so strips and cuts still differ. `false` turns that off, `true` forces it on. |
| `out` | Output path, or pass `--out`. |

## Writing the text

The type is small and each act lasts a few seconds, so every line has to be read in one glance.

- Two to four words per line, sentence case, ending in a full stop: "One video." "Every look, live."
- `cards` is a pair of single words that belong together: "Shuffle." / "Remix.", "Build." / "Ship."
- The counter is the loudest thing in the video. Use a real figure the user gave you or one you can verify in their material; if there is none, ask, or drop `to` rather than inventing a number.
- Lines too wide for the frame are shrunk to fit, which makes them hard to read. If the storyboard shows small text, shorten the line.

## When something looks off

- **Text hard to read over a clip:** the text has a soft shadow but very busy, bright footage still fights it. Reorder clips so a calmer one sits under that act, or shorten the line.
- **Subject cut off in strips:** each strip shows the centre slice of its clip. Clips with an off-centre subject suit the lens and cards acts better; with few clips, consider `"acts"` without `strips`.
- **Clip looks stretched or wrong way up:** phone footage with odd rotation data. Re-encode it first: `ffmpeg -i in.mov -c:v libx264 -crf 18 out.mp4`.
- **A different edit is wanted** (other timings, a new act): the acts are small classes in `scripts/make_teaser.py`, each with a `render(t, canvas)` method. Copy the script next to the spec and change the copy, so the skill's version keeps working for everyone else.

`assets/example-spec.json` is a complete spec to start from. Fonts (Geist and Geist Mono, SIL Open Font License) are in `assets/fonts/`.
