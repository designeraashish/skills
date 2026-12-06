#!/usr/bin/env python3
"""Promo teaser renderer.

Turns up to 10 clips (video or image) plus a few short lines of text into a
fast-cut promo teaser in five acts: strips, counter, lens, cards, end card.

    python3 make_teaser.py spec.json --storyboard board.png   # quick check, ~10 s
    python3 make_teaser.py spec.json                          # full render
    python3 make_teaser.py spec.json --draft                  # half size, 30 fps

The video is motion only (silent track). Next to it the script writes
<video>.cues.json: every cut, wipe, text entrance and transition with its time
and frame, so music and sound effects can be placed afterwards.

Needs ffmpeg/ffprobe on PATH and Python with Pillow and numpy.
"""
import argparse
import datetime
import json
import math
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(HERE, "..", "assets", "fonts")
SIZES = {"16:9": (1920, 1080), "3:2": (1620, 1080), "1:1": (1080, 1080),
         "4:5": (1080, 1350), "9:16": (1080, 1920)}
ACT_WEIGHTS = {"strips": 7.0, "counter": 8.0, "lens": 6.0, "cards": 6.0, "end": 3.0}
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
EXTRA_LOOKS = ["mono", "pixel", "duotone", "invert", "threshold"]
FONTS = {
    "sans": ["Geist-Regular.otf", "/System/Library/Fonts/Helvetica.ttc"],
    "sans-medium": ["Geist-Medium.otf", "/System/Library/Fonts/Helvetica.ttc"],
    "mono": ["GeistMono-Regular.otf", "/System/Library/Fonts/Menlo.ttc"],
    "mono-medium": ["GeistMono-Medium.otf", "/System/Library/Fonts/Menlo.ttc"],
}


# ---------- small helpers ----------

def clamp(v, a=0.0, b=1.0):
    return a if v < a else b if v > b else v


def seg(t, a, b):
    return clamp((t - a) / (b - a)) if b > a else float(t >= b)


def ease_out(p):
    return 1 - (1 - p) ** 3


def ease_in(p):
    return p ** 3


def ease_io(p):
    return 4 * p ** 3 if p < 0.5 else 1 - (-2 * p + 2) ** 3 / 2


def lerp(a, b, p):
    return a + (b - a) * p


def hex_rgb(s):
    s = s.lstrip("#")
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def die(msg):
    sys.exit("make_teaser: " + msg)


_font_cache = {}


def font(kind, size):
    size = max(6, int(round(size)))
    key = (kind, size)
    if key not in _font_cache:
        for cand in FONTS[kind]:
            path = cand if os.path.isabs(cand) else os.path.join(FONT_DIR, cand)
            if os.path.exists(path):
                _font_cache[key] = ImageFont.truetype(path, size)
                break
        else:
            _font_cache[key] = ImageFont.load_default()
    return _font_cache[key]


_text_cache = {}


def text_rgba(txt, kind, size, color=(255, 255, 255), shadow=0.45):
    """White text with a soft dark shadow so it stays readable on any clip.
    Returns (rgba array, pad): blit at (x - pad, y - pad) to put the text box at x, y."""
    key = (txt, kind, int(round(size)), color, shadow)
    if key in _text_cache:
        return _text_cache[key]
    f = font(kind, size)
    asc, desc = f.getmetrics()
    w = int(math.ceil(f.getlength(txt))) + 2
    pad = int(size * 0.5) + 2
    im = Image.new("L", (w + 2 * pad, asc + desc + 2 * pad), 0)
    ImageDraw.Draw(im).text((pad, pad), txt, font=f, fill=255)
    m = np.asarray(im, np.float32) / 255
    if shadow:
        sh = np.asarray(im.filter(ImageFilter.GaussianBlur(size * 0.22)), np.float32) / 255 * shadow
    else:
        sh = np.zeros_like(m)
    a = m + sh * (1 - m)
    out = np.zeros(m.shape + (4,), np.uint8)
    ratio = np.divide(m, a, out=np.zeros_like(m), where=a > 0)
    for c in range(3):
        out[..., c] = (color[c] * ratio).astype(np.uint8)
    out[..., 3] = (a * 255).astype(np.uint8)
    _text_cache[key] = (out, pad)
    return _text_cache[key]


def text_width(txt, kind, size):
    return font(kind, size).getlength(txt)


def fit_size(txt, kind, size, maxw):
    while size > 10 and text_width(txt, kind, size) > maxw:
        size *= 0.94
    return size


def blit(dst, rgba, x, y, op=1.0):
    H, W = dst.shape[:2]
    h, w = rgba.shape[:2]
    x, y = int(round(x)), int(round(y))
    x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, W), min(y + h, H)
    if x1 <= x0 or y1 <= y0 or op <= 0:
        return
    s = rgba[y0 - y:y1 - y, x0 - x:x1 - x]
    a = s[..., 3:4].astype(np.uint16)
    if op < 1:
        a = (a * int(op * 256)) >> 8
    d = dst[y0:y1, x0:x1].astype(np.uint16)
    dst[y0:y1, x0:x1] = ((d * (255 - a) + s[..., :3].astype(np.uint16) * a + 127) // 255).astype(np.uint8)


def draw_text(dst, txt, kind, size, x, y, op=1.0, anchor="l", color=(255, 255, 255), shadow=0.45):
    """x, y is the top-left of the text box (anchor l), its top-centre (c) or top-right (r)."""
    if not txt:
        return
    rgba, pad = text_rgba(txt, kind, size, color, shadow)
    w = rgba.shape[1] - 2 * pad
    if anchor == "c":
        x -= w / 2
    elif anchor == "r":
        x -= w
    blit(dst, rgba, x - pad, y - pad, op)


def typed(txt, t, start, cps=24):
    """Typewriter: the part of txt visible at time t."""
    if t <= start:
        return ""
    return txt[:int((t - start) * cps) + 1]


# ---------- dot-matrix numbers ----------

_dot_cache = {}


def dot_grid(txt, rows):
    """Rasterise txt in a mono font onto a coarse grid: True where a dot goes."""
    ss = 8
    f0 = font("mono-medium", 200)
    b = f0.getbbox("0")
    f = font("mono-medium", 200 * rows * ss / (b[3] - b[1]))
    b = f.getbbox("0")
    adv = f.getlength("0")
    cols = max(1, int(round(adv / ss)))
    grids = []
    for ch in txt:
        im = Image.new("L", (cols * ss, rows * ss), 0)
        ImageDraw.Draw(im).text(((cols * ss - adv) / 2, -b[1]), ch, font=f, fill=255)
        g = np.asarray(im.resize((cols, rows), Image.BOX)) > 96
        grids.append(g)
    return np.concatenate(grids, axis=1)


def dot_rgba(txt, rows, pitch):
    key = (txt, rows, pitch)
    if key in _dot_cache:
        return _dot_cache[key]
    g = dot_grid(txt, rows)
    cell = np.zeros((pitch, pitch), np.float32)
    sq = max(1, int(round(pitch * 0.78)))
    cell[:sq, :sq] = 1
    m = np.kron(g.astype(np.float32), cell)
    pad = pitch * 2
    m = np.pad(m, pad)
    sh = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(pitch * 0.9)), np.float32) / 255 * 0.35
    a = m + sh * (1 - m)
    out = np.zeros(m.shape + (4,), np.uint8)
    out[..., :3] = (255 * np.divide(m, a, out=np.zeros_like(m), where=a > 0))[..., None].astype(np.uint8)
    out[..., 3] = (a * 255).astype(np.uint8)
    _dot_cache[key] = (out, pad)
    return _dot_cache[key]


# ---------- looks (only used to add variety when there are few clips) ----------

def luma(f):
    return ((f[..., 0].astype(np.uint16) * 77 + f[..., 1].astype(np.uint16) * 150
             + f[..., 2].astype(np.uint16) * 29) >> 8).astype(np.uint8)


def apply_look(f, look, ctx):
    if look in (None, "none"):
        return f
    if look == "invert":
        return 255 - f
    if look == "pixel":
        b = max(2, int(round(26 * ctx.u)))
        small = f[b // 2::b, b // 2::b]
        big = np.repeat(np.repeat(small, b, axis=0), b, axis=1)
        h, w = f.shape[:2]
        if big.shape[0] < h or big.shape[1] < w:
            big = np.pad(big, ((0, max(0, h - big.shape[0])), (0, max(0, w - big.shape[1])), (0, 0)), mode="edge")
        return big[:h, :w]
    g = luma(f)
    return ctx.luts[look][g]


def make_luts(accent):
    x = np.arange(256, dtype=np.float32)[:, None] / 255
    acc = np.array(accent, np.float32)[None, :]
    dark = np.array((10, 10, 18), np.float32)[None, :]
    white = np.array((250, 246, 240), np.float32)[None, :]
    mono = np.clip((x - 0.5) * 1.15 + 0.5, 0, 1) * 255
    duo = np.where(x < 0.6, dark + (acc - dark) * (x / 0.6), acc + (white - acc) * ((x - 0.6) / 0.4))
    thr = np.where(x > 0.5, 245.0, 12.0)
    return {"mono": np.repeat(mono, 3, 1).astype(np.uint8), "duotone": duo.astype(np.uint8),
            "threshold": np.repeat(thr, 3, 1).astype(np.uint8)}


# ---------- clip sources ----------

class Source:
    """One clip, cover-fitted, read a frame at a time. Clip time follows the
    teaser's own clock, so the same clip lines up across acts."""

    def __init__(self, ctx, v, crop=None, box=None, look=None):
        self.ctx = ctx
        clip = ctx.clips[v["clip"]]
        self.look = look or v["look"]
        W, H = box if box else (ctx.W, ctx.H)
        self.proc = None
        if clip["image"]:
            im = ImageOps.fit(Image.open(clip["path"]).convert("RGB"), (W, H), Image.LANCZOS)
            a = np.asarray(im)
            if crop:
                x, y, w, h = crop
                a = a[y:y + h, x:x + w]
            self.static = a
            return
        self.static = None
        vf = (f"scale='ceil(max({W}/iw,{H}/ih)*iw)':'ceil(max({W}/iw,{H}/ih)*ih)',"
              f"crop={W}:{H},setsar=1")
        self.w, self.h = W, H
        if crop:
            x, y, w, h = crop
            vf += f",crop={w}:{h}:{x}:{y}"
            self.w, self.h = w, h
        vf += f",fps={ctx.fps}"
        start = ctx.tg % max(clip["dur"] - 0.05, 0.05)
        cmd = ["ffmpeg", "-v", "error", "-stream_loop", "-1", "-ss", f"{start:.3f}", "-i", clip["path"],
               "-an", "-vf", vf, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
        self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.n = self.w * self.h * 3
        self.last = np.zeros((self.h, self.w, 3), np.uint8)
        ctx.open_sources.add(self)

    def next(self):
        if self.static is not None:
            f = self.static
        else:
            buf = self.proc.stdout.read(self.n) if self.proc else b""
            if len(buf) == self.n:
                self.last = np.frombuffer(buf, np.uint8).reshape(self.h, self.w, 3)
            f = self.last
        return apply_look(f, self.look, self.ctx)

    def close(self):
        if self.proc:
            try:
                self.proc.stdout.close()
                self.proc.kill()
                self.proc.wait()
            except Exception:
                pass
            self.proc = None
            self.ctx.open_sources.discard(self)


class Ctx:
    def cue(self, dt, kind, note="", length=None):
        """Log a moment a sound designer would care about (dt = seconds into the current act)."""
        c = {"t": round(self.act_t0 + dt, 3), "act": self.act_name, "type": kind}
        if note:
            c["note"] = note
        if length:
            c["length"] = round(length, 3)
        self.cues.append(c)


# ---------- acts ----------

class Act:
    def __init__(self, ctx, dur, prev):
        self.ctx, self.dur, self.prev = ctx, dur, prev
        self.sources = []

    def open(self, vi, **kw):
        s = Source(self.ctx, self.ctx.variants[vi % len(self.ctx.variants)], **kw)
        self.sources.append(s)
        return s

    def close(self):
        for s in self.sources:
            s.close()


class Strips(Act):
    """Vertical strips, a different clip in each, swapping in staggered wipes.
    One strip widens to fill the frame at the end."""

    def __init__(self, ctx, dur, prev):
        super().__init__(ctx, dur, prev)
        W, H = ctx.W, ctx.H
        self.ns = int(clamp(round(W / (H * 0.27)), 3, 6))
        self.edges = [int(round(v)) for v in np.linspace(0, W, self.ns + 1)]
        self.gap = max(1, int(round(2 * ctx.u)))
        self.sw = max(self.edges[i + 1] - self.edges[i] for i in range(self.ns))
        self.sx = (W - self.sw) // 2
        nv = len(ctx.variants)
        self.shift = self.ns if nv > self.ns else 1
        self.phase_t = [0.0, dur * 0.36, dur * 0.66]
        self.stag, self.wipe, self.ex = 0.07, 0.55, 0.5
        self.src = [dict() for _ in range(self.ns)]
        self.full = None
        self.text = ctx.text.get("strips", "")
        self.m = self.ns // 2
        for k, pt in enumerate(self.phase_t):
            for i in range(self.ns):
                ctx.cue(pt + i * self.stag, "strip_wipe", f"strip {i + 1} of {self.ns}, " +
                        ("slides in" if k == 0 else "swaps clip"), self.wipe)
        if self.text:
            ctx.cue(0.7, "text_in", self.text, len(self.text) / 24)
        ctx.cue(dur - self.ex, "strip_expand", "one strip widens to fill the frame", self.ex)

    def vi(self, i, ph):
        return ctx_variant_index(self.ctx, i + ph * self.shift)

    def render(self, t, canvas):
        ctx = self.ctx
        W, H = ctx.W, ctx.H
        canvas[:] = 0
        for i in range(self.ns):
            x0 = self.edges[i]
            w = self.edges[i + 1] - x0 - (self.gap if i < self.ns - 1 else 0)
            ph = -1
            for k, pt in enumerate(self.phase_t):
                if t >= pt + i * self.stag:
                    ph = k
            if ph < 0:
                continue
            p = ease_out(seg(t, self.phase_t[ph] + i * self.stag, self.phase_t[ph] + i * self.stag + self.wipe))
            if ph not in self.src[i]:
                self.src[i][ph] = self.open(self.vi(i, ph), crop=(self.sx, 0, self.sw, H))
            new = self.src[i][ph].next()[:, :w]
            old_src = self.src[i].get(ph - 1)
            if p >= 1:
                if old_src:
                    old_src.close()
                    self.src[i].pop(ph - 1)
                canvas[:, x0:x0 + w] = new
                continue
            off = int(round((1 - p) * H))
            old = old_src.next()[:, :w] if old_src else None
            if i % 2 == 0:
                canvas[:H - off, x0:x0 + w] = new[off:]
                if old is not None and off:
                    canvas[H - off:, x0:x0 + w] = old[:off]
            else:
                canvas[off:, x0:x0 + w] = new[:H - off]
                if old is not None and off:
                    canvas[:off, x0:x0 + w] = old[H - off:]
        pe = seg(t, self.dur - self.ex, self.dur)
        if pe > 0:
            carry = self.vi(self.m, len(self.phase_t) - 1)
            ctx.carry = carry
            if self.full is None:
                self.full = self.open(carry)
            f = self.full.next()
            p = ease_io(pe)
            a = int(round(lerp(self.edges[self.m], 0, p)))
            b = int(round(lerp(self.edges[self.m + 1], W, p)))
            s0 = int(round(lerp(self.sx, 0, p)))
            s0 = min(s0, W - (b - a))
            canvas[:, a:b] = f[:, s0:s0 + (b - a)]
        m = ctx.margin
        size = fit_size(self.text, "sans", 48 * ctx.u, W - 2 * m)
        draw_text(canvas, typed(self.text, t, 0.7), "sans", size, m, H - m - size * 1.2, op=1 - pe)


def ctx_variant_index(ctx, k):
    return k % len(ctx.variants)


class Counter(Act):
    """Fast cuts under a big dot-matrix number that counts up to the user's figure.
    style 'frames': one clip in mono behind, two framed insets cutting instead."""

    def __init__(self, ctx, dur, prev):
        super().__init__(ctx, dur, prev)
        W, H = ctx.W, ctx.H
        c = ctx.text.get("counter") or {}
        self.to = c.get("to")
        self.suffix = str(c.get("suffix", "")) if self.to is not None else ""
        self.unit = c.get("unit", "")
        self.style = c.get("style", "cuts")
        self.hold = min(1.8, dur * 0.3)
        cuts, t = [], 0.0
        while t < dur - self.hold - 0.2:
            cuts.append(t)
            t += lerp(0.5, 0.2, math.sin(math.pi * t / (dur - self.hold)))
        cuts.append(dur - self.hold)
        self.cuts = cuts
        self.idx = -1
        self.cur = None
        for i, c in enumerate(cuts):
            if self.style == "frames":
                ctx.cue(c, "inset_cut", "a framed inset changes clip")
            else:
                v = ctx.variants[ctx_variant_index(ctx, ctx.carry + i) if i else ctx.carry]
                if i:
                    ctx.cue(c, "cut", ("hard cut to " + v["label"]) if v["label"] else "hard cut")
        if self.to is not None:
            ctx.cue(dur * 0.05, "count_start", f"number starts counting up to {self.to}",
                    dur - self.hold - dur * 0.05)
            ctx.cue(dur - self.hold, "count_land", f"number lands on {self.to}{self.suffix}")
        if self.unit:
            ctx.cue(dur - self.hold + 0.15 if self.to is not None else 0.3, "text_in", self.unit,
                    len(self.unit) / 24)
        if self.to is not None:
            self.digits = len(str(int(self.to)))
            full = "0" * self.digits + self.suffix
            self.rows = 22
            probe = dot_grid("0", self.rows).shape[1]
            self.pitch = max(2, int(min(0.30 * min(H, W * 1.2) / self.rows, 0.62 * W / (probe * len(full)))))
        if self.style == "frames":
            self.bg = self.open(ctx.carry, look="mono")
            if W >= H * 1.25:
                s = int(0.37 * H)
                self.rects = [(int(0.36 * W - s / 2), int(0.34 * H - s / 2), s),
                              (int(0.76 * W - s / 2), int(0.58 * H - s / 2), s)]
            elif W >= H:
                s = int(0.30 * H)
                self.rects = [(int(0.30 * W - s / 2), int(0.24 * H - s / 2), s),
                              (int(0.72 * W - s / 2), int(0.46 * H - s / 2), s)]
            else:
                s = int(0.42 * W)
                self.rects = [(int(0.30 * W - s / 2), int(0.20 * H - s / 2), s),
                              (int(0.66 * W - s / 2), int(0.50 * H - s / 2), s)]
            self.inset = [None, None]
            self.inset_v = [None, None]
            self.reticle = self.make_reticle(self.rects[0][2])

    def make_reticle(self, side):
        r = int(side * 0.17)
        lw = max(1, int(round(2 * self.ctx.u)))
        n = 2 * r + 4 * lw
        im = Image.new("L", (n * 2, n * 2), 0)
        d = ImageDraw.Draw(im)
        c = n
        d.ellipse((c - 2 * r, c - 2 * r, c + 2 * r, c + 2 * r), outline=255, width=lw * 2)
        k = int(r * 0.36)
        d.line((c - k, c, c + k, c), fill=255, width=lw * 2)
        d.line((c, c - k, c, c + k), fill=255, width=lw * 2)
        a = np.asarray(im.resize((n, n), Image.LANCZOS))
        out = np.full((n, n, 4), 255, np.uint8)
        out[..., 3] = a
        return out

    def render(self, t, canvas):
        ctx = self.ctx
        W, H = ctx.W, ctx.H
        m = ctx.margin
        idx = max(i for i, c in enumerate(self.cuts) if t >= c)
        changed = idx != self.idx
        self.idx = idx
        if self.style == "frames":
            canvas[:] = (self.bg.next().astype(np.uint16) * 200 >> 8).astype(np.uint8)
            if changed:
                j = idx % 2
                if self.inset[j]:
                    self.inset[j].close()
                vi = ctx_variant_index(ctx, ctx.carry + 1 + idx)
                self.inset_v[j] = vi
                s = self.rects[j][2]
                self.inset[j] = self.open(vi, box=(s, s))
                if idx == 0:
                    vi2 = ctx_variant_index(ctx, ctx.carry + 2)
                    self.inset_v[1] = vi2
                    self.inset[1] = self.open(vi2, box=(self.rects[1][2],) * 2)
            lw = max(1, int(round(2 * ctx.u)))
            L = int(round(13 * ctx.u))
            for j, (x, y, s) in enumerate(self.rects):
                if not self.inset[j]:
                    continue
                canvas[y:y + s, x:x + s] = self.inset[j].next()
                for cx, cy in ((x, y), (x + s, y), (x, y + s), (x + s, y + s)):
                    canvas[max(cy - lw // 2, 0):cy - lw // 2 + lw, max(cx - L, 0):cx + L] = 255
                    canvas[max(cy - L, 0):cy + L, max(cx - lw // 2, 0):cx - lw // 2 + lw] = 255
                n = self.reticle.shape[0]
                blit(canvas, self.reticle, x + s / 2 - n / 2, y + s / 2 - n / 2, 0.9)
                lab = ctx.variants[self.inset_v[j]]["label"]
                size = fit_size(lab, "mono-medium", 22 * ctx.u, s)
                draw_text(canvas, lab, "mono-medium", size, x, y - size * 1.9)
            label = ctx.variants[ctx.carry]["label"]
            last = ctx.carry
        else:
            if changed:
                if self.cur:
                    self.cur.close()
                self.vi_now = ctx_variant_index(ctx, ctx.carry + idx) if idx else ctx.carry
                self.cur = self.open(self.vi_now)
            canvas[:] = self.cur.next()
            label = ctx.variants[self.vi_now]["label"]
            last = self.vi_now
        if t >= self.dur - 0.1:
            ctx.carry_next = last
        draw_text(canvas, label, "mono", 21 * ctx.u, m, m, op=0.85)
        end = self.dur - self.hold
        if self.to is not None:
            p = seg(t, self.dur * 0.05, end)
            v = int(round(self.to * ease_io(p)))
            s = str(v).zfill(self.digits) + (self.suffix if p >= 1 else "")
            rgba, pad = dot_rgba(s, self.rows, self.pitch)
            nh = self.rows * self.pitch
            y = H - m - nh
            blit(canvas, rgba, m - pad, y - pad)
            if self.unit:
                nw = rgba.shape[1] - 2 * pad
                size = fit_size(self.unit, "sans", 92 * ctx.u, max(60, W - m * 2 - nw - 24 * ctx.u))
                draw_text(canvas, typed(self.unit, t, end + 0.15), "sans", size,
                          m + nw + 18 * ctx.u, H - m - size * 1.17)
        elif self.unit:
            size = fit_size(self.unit, "sans", 48 * ctx.u, W - 2 * m)
            draw_text(canvas, typed(self.unit, t, 0.3), "sans", size, m, H - m - size * 1.2)

    def close(self):
        if hasattr(self.ctx, "carry_next"):
            self.ctx.carry = self.ctx.carry_next
        super().close()


class Lens(Act):
    """One clip full-bleed; a drifting round lens shows another. The lens ends by
    opening up to fill the frame."""

    def __init__(self, ctx, dur, prev):
        super().__init__(ctx, dur, prev)
        self.base = self.open(ctx.carry)
        self.vb = ctx_variant_index(ctx, ctx.carry + 1)
        self.vc = ctx_variant_index(ctx, ctx.carry + 2)
        self.lens = self.open(self.vb)
        self.switch = dur * 0.5
        self.switched = False
        self.R = min(ctx.W, ctx.H) * (0.27 if ctx.W > ctx.H else 0.33)
        self.text = ctx.text.get("lens", "")
        self.ex = 0.65
        ctx.carry = self.vc
        ctx.cue(0.1, "lens_in", "round lens pops in", 0.45)
        if self.text:
            ctx.cue(0.5, "text_in", self.text, len(self.text) / 24)
        ctx.cue(self.switch, "lens_switch", "lens blinks and shows a new clip", 0.32)
        ctx.cue(dur - self.ex, "lens_open", "lens opens up to fill the frame", self.ex)

    def render(self, t, canvas):
        ctx = self.ctx
        W, H = ctx.W, ctx.H
        canvas[:] = self.base.next()
        if t >= self.switch and not self.switched:
            self.lens.close()
            self.lens = self.open(self.vc)
            self.switched = True
        lf = self.lens.next()
        cx = W * (0.5 + 0.22 * math.sin(2 * math.pi * 0.11 * t + 3.6))
        cy = H * (0.52 + 0.15 * math.sin(2 * math.pi * 0.17 * t + 2.0))
        r = self.R * ease_out(seg(t, 0.1, 0.55))
        r *= 1 - 0.18 * math.sin(math.pi * seg(t, self.switch - 0.16, self.switch + 0.16))
        pe = seg(t, self.dur - self.ex, self.dur)
        if pe > 0:
            r = lerp(r, math.hypot(W, H), ease_in(pe))
        if r > 1:
            x0, x1 = int(max(cx - r - 3, 0)), int(min(cx + r + 3, W))
            y0, y1 = int(max(cy - r - 3, 0)), int(min(cy + r + 3, H))
            yy, xx = np.ogrid[y0:y1, x0:x1]
            d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
            a = np.clip(r - d + 0.5, 0, 1)[..., None]
            lw = 1.3 * ctx.u
            ring = (np.clip(lw - np.abs(d - r) + 0.5, 0, 1) * 0.85 * (1 - pe))[..., None]
            reg = canvas[y0:y1, x0:x1].astype(np.float32) * (1 - a) + lf[y0:y1, x0:x1].astype(np.float32) * a
            reg = reg * (1 - ring) + 255 * ring
            canvas[y0:y1, x0:x1] = reg.astype(np.uint8)
            lab = ctx.variants[self.vc if self.switched else self.vb]["label"]
            draw_text(canvas, lab, "mono", 20 * ctx.u, cx, cy + r + 12 * ctx.u, op=(1 - pe) * seg(t, 0.4, 0.7),
                      anchor="c")
        m = ctx.margin
        size = fit_size(self.text, "sans", 48 * ctx.u, W - 2 * m)
        draw_text(canvas, typed(self.text, t, 0.5), "sans", size, m, m, op=1 - pe)


class Cards(Act):
    """A stack of rounded cards shuffling on a dark background, a word above and below."""

    def __init__(self, ctx, dur, prev):
        super().__init__(ctx, dur, prev)
        W, H = ctx.W, ctx.H
        self.ch = int(min(0.45 * H, 0.6 * W / 0.78))
        self.cw = int(self.ch * 0.78)
        ss = 3
        mask = Image.new("L", (self.cw * ss, self.ch * ss), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, self.cw * ss - 1, self.ch * ss - 1),
                                               radius=int(self.ch * 0.055 * ss), fill=255)
        self.mask = mask.resize((self.cw, self.ch), Image.LANCZOS)
        pad = int(self.ch * 0.12)
        sh = Image.new("L", (self.cw + 2 * pad, self.ch + 2 * pad), 0)
        sh.paste(self.mask, (pad, pad))
        self.shadow = sh.filter(ImageFilter.GaussianBlur(pad * 0.4)).point(lambda v: int(v * 0.55))
        words = ctx.text.get("cards") or []
        if isinstance(words, str):
            words = [words]
        self.words = (list(words) + ["", ""])[:2]
        self.beat = 0.62
        self.exit = 0.45
        self.deck = {}
        self.first = ctx.carry + 1
        ctx.cue(0.0, "cards_in", "card stack rises from below", 0.7)
        for w, st in zip(self.words, (0.25, 0.95)):
            if w:
                ctx.cue(st, "text_in", w, len(w) / 24)
        k = 0
        while (k + 1) * self.beat <= dur - self.exit + 0.01:
            ctx.cue(k * self.beat, "card_shuffle", "top card swings out to the " +
                    ("right" if k % 2 == 0 else "left") + " and tucks under the stack", self.beat)
            k += 1
        ctx.cue(dur - self.exit, "fade_out", "cards fade to the dark background", self.exit)

    def card(self, j, cx, cy, rot, canvas):
        if j not in self.deck:
            self.deck[j] = self.open(self.first + j, box=(self.cw, self.ch))
        f = self.deck[j].next().copy()
        ctx = self.ctx
        lab = ctx.variants[ctx_variant_index(ctx, self.first + j)]["label"]
        if lab:
            size = fit_size(lab, "mono", 17 * ctx.u, self.cw * 0.84)
            draw_text(f, lab, "mono", size, self.cw * 0.07, self.ch - self.cw * 0.07 - size * 1.2)
        im = Image.fromarray(f).convert("RGBA")
        im.putalpha(self.mask)
        sh = Image.new("RGBA", self.shadow.size, (0, 0, 0, 0))
        sh.putalpha(self.shadow)
        for layer, dy in ((sh, self.ch * 0.03), (im, 0)):
            r = np.asarray(layer.rotate(rot, resample=Image.BICUBIC, expand=True))
            blit(canvas, r, cx - r.shape[1] / 2, cy - r.shape[0] / 2 + dy)

    def rest(self, j):
        u = self.ctx.u
        return ([-5, 6, -3, 4][j % 4] * u, [3, -2, 4, -3][j % 4] * u, [-4.0, 3.0, -2.0, 5.0][j % 4])

    def render(self, t, canvas):
        ctx = self.ctx
        W, H = ctx.W, ctx.H
        canvas[:] = ctx.bg
        k = int(t / self.beat)
        p = ease_io((t - k * self.beat) / self.beat)
        for j in [j for j in self.deck if j < k]:
            self.deck.pop(j).close()
        rise = (1 - ease_out(seg(t, 0.0, 0.7))) * H * 0.75
        cx0, cy0 = W / 2, H / 2 + rise
        side = 1 if k % 2 == 0 else -1
        e = math.sin(math.pi * p)

        def moving():
            dx, dy, rot = self.rest(k)
            self.card(k, cx0 + dx + side * self.cw * 1.02 * e, cy0 + dy - self.ch * 0.05 * e,
                      rot - side * 13 * e, canvas)

        def still(j):
            dx, dy, rot = self.rest(j)
            self.card(j, cx0 + dx, cy0 + dy, rot, canvas)

        if p < 0.5:
            still(k + 2)
            still(k + 1)
            moving()
        else:
            moving()
            still(k + 2)
            still(k + 1)
        top = H / 2 - self.ch / 2
        size = 58 * ctx.u
        s0 = fit_size(self.words[0], "sans", size, W * 0.9)
        s1 = fit_size(self.words[1], "sans", size, W * 0.9)
        # keep the centre of each word fixed while it types on
        for word, sz, y, start in ((self.words[0], s0, top / 2 - s0 * 0.6, 0.25),
                                   (self.words[1], s1, H - top / 2 - s1 * 0.6, 0.95)):
            if word:
                x = W / 2 - text_width(word, "sans", sz) / 2
                draw_text(canvas, typed(word, t, start), "sans", sz, x, y, shadow=0)
        pe = seg(t, self.dur - self.exit, self.dur)
        if pe > 0:
            a = int(ease_io(pe) * 256)
            canvas[:] = ((canvas.astype(np.uint16) * (256 - a) + ctx.bg.astype(np.uint16) * a) >> 8).astype(np.uint8)
        if self.prev is not None:
            pi = seg(t, 0, 0.35)
            if pi < 1:
                a = int(pi * 256)
                canvas[:] = ((self.prev.astype(np.uint16) * (256 - a) + canvas.astype(np.uint16) * a) >> 8
                             ).astype(np.uint8)


class End(Act):
    """Logo, the name or URL, and a tagline on the dark background."""

    def __init__(self, ctx, dur, prev):
        super().__init__(ctx, dur, prev)
        e = ctx.text.get("end") or {}
        if isinstance(e, str):
            e = {"title": e}
        self.title = e.get("title") or e.get("url") or ""
        self.tagline = e.get("tagline", "")
        self.logo = None
        if e.get("logo"):
            im = Image.open(os.path.expanduser(e["logo"])).convert("RGBA")
            h = int(64 * ctx.u)
            self.logo = np.asarray(im.resize((max(1, int(im.width * h / im.height)), h), Image.LANCZOS))
        step = 0
        for name, present in (("logo", self.logo is not None), ("title", True), ("tagline", True)):
            if present:
                if name == "logo" or getattr(self, name, ""):
                    ctx.cue(0.15 + step * 0.16, "end_in", f"{name} fades in", 0.55)
                step += 1

    def render(self, t, canvas):
        ctx = self.ctx
        W, H = ctx.W, ctx.H
        u = ctx.u
        canvas[:] = ctx.bg
        ts = fit_size(self.title, "sans-medium", 46 * u, W * 0.86)
        gs = fit_size(self.tagline, "sans", 23 * u, W * 0.86)
        lh = self.logo.shape[0] if self.logo is not None else 0
        total = lh + (22 * u if lh else 0) + ts * 1.25 + (gs * 1.9 if self.tagline else 0)
        y = H / 2 - total / 2
        step = 0

        def anim():
            nonlocal step
            p = ease_out(seg(t, 0.15 + step * 0.16, 0.7 + step * 0.16))
            step += 1
            return p, (1 - p) * 16 * u

        if self.logo is not None:
            p, dy = anim()
            blit(canvas, self.logo, W / 2 - self.logo.shape[1] / 2, y + dy, p)
            y += lh + 22 * u
        p, dy = anim()
        draw_text(canvas, self.title, "sans-medium", ts, W / 2, y + dy, op=p, anchor="c", shadow=0)
        y += ts * 1.45
        p, dy = anim()
        draw_text(canvas, self.tagline, "sans", gs, W / 2, y + dy, op=p * 0.62, anchor="c", shadow=0)


ACTS = {"strips": Strips, "counter": Counter, "lens": Lens, "cards": Cards, "end": End}


# ---------- setup ----------

def make_bg(W, H, accent):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx /= W
    yy /= H
    acc = np.array(accent, np.float32)
    bg = np.empty((H, W, 3), np.float32)
    bg[:] = np.array((7, 5, 6), np.float32) + acc * 0.025
    g1 = np.exp(-(((xx - 0.05) / 0.55) ** 2 + ((yy - 1.05) / 0.5) ** 2))
    g2 = np.exp(-(((xx - 0.95) / 0.5) ** 2 + ((yy - 0.25) / 0.45) ** 2))
    bg += acc * 0.17 * g1[..., None] + (acc * 0.05 + 10) * g2[..., None]
    noise = np.random.default_rng(7).uniform(-1.2, 1.2, (H, W, 1)).astype(np.float32)
    return np.clip(bg + noise, 0, 255).astype(np.uint8)


def probe_duration(path):
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                             capture_output=True, text=True).stdout.strip()
        return float(out)
    except Exception:
        return 0.0


def load_spec(path):
    with open(path) as fh:
        spec = json.load(fh)
    base = os.path.dirname(os.path.abspath(path))
    clips = []
    for c in spec.get("clips", []):
        if isinstance(c, str):
            c = {"path": c}
        p = os.path.expanduser(c["path"])
        if not os.path.isabs(p):
            p = os.path.join(base, p)
        if not os.path.exists(p):
            die(f"clip not found: {p}")
        image = os.path.splitext(p)[1].lower() in IMAGE_EXT
        dur = 0.0 if image else probe_duration(p)
        if not image and dur <= 0:
            die(f"cannot read this clip as video: {p}")
        clips.append({"path": p, "label": c.get("label", ""), "image": image, "dur": dur})
    if not 1 <= len(clips) <= 10:
        die(f"give 1 to 10 clips (got {len(clips)})")
    spec["clips"] = clips
    return spec


def build_variants(clips, looks):
    n = len(clips)
    use = (n < 4) if looks in (None, "auto") else bool(looks)
    if not use:
        return [{"clip": i, "look": "none", "label": c["label"]} for i, c in enumerate(clips)]
    out = []
    for k in range(max(6, n * 2)):
        ci, rnd = k % n, k // n
        look = "none" if rnd == 0 else EXTRA_LOOKS[(rnd - 1 + ci) % len(EXTRA_LOOKS)]
        lab = clips[ci]["label"]
        if look != "none":
            lab = f"{lab} / {look.capitalize()}" if lab else look.capitalize()
        out.append({"clip": ci, "look": look, "label": lab})
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("spec")
    ap.add_argument("--out", help="output .mp4 (default: ~/Downloads/<name> <size> <secs>s <date>.mp4)")
    ap.add_argument("--draft", action="store_true", help="half size, 30 fps: about 4x faster")
    ap.add_argument("--storyboard", metavar="PNG", help="write a contact sheet of the acts instead of a video")
    args = ap.parse_args()

    spec = load_spec(args.spec)
    size = spec.get("size", "16:9")
    if size not in SIZES:
        die(f"size must be one of {', '.join(SIZES)}")
    W, H = SIZES[size]
    fps = int(spec.get("fps", 60))
    duration = float(spec.get("duration", 30))
    if not 8 <= duration <= 90:
        die("duration must be between 8 and 90 seconds")
    scale = 1.0
    if args.storyboard:
        scale, fps = 0.3, 8
    elif args.draft:
        scale, fps = 0.5, 30
    W, H = int(W * scale) // 2 * 2, int(H * scale) // 2 * 2

    ctx = Ctx()
    ctx.W, ctx.H, ctx.fps = W, H, fps
    ctx.u = min(W, H) / 1080
    ctx.margin = int(round(44 * ctx.u))
    ctx.accent = hex_rgb(spec.get("accent", "#ff4a2e"))
    ctx.luts = make_luts(ctx.accent)
    ctx.clips = spec["clips"]
    ctx.variants = build_variants(ctx.clips, spec.get("looks", "auto"))
    ctx.text = spec.get("text", {})
    ctx.bg = make_bg(W, H, ctx.accent)
    ctx.carry = 0
    ctx.tg = 0.0
    ctx.open_sources = set()
    ctx.cues, ctx.act_t0, ctx.act_name = [], 0.0, ""

    names = spec.get("acts") or ["strips", "counter", "lens", "cards", "end"]
    for n in names:
        if n not in ACTS:
            die(f"unknown act '{n}' (use {', '.join(ACTS)})")
    total_w = sum(ACT_WEIGHTS[n] for n in names)
    sched, t0 = [], 0.0
    for n in names:
        d = duration * ACT_WEIGHTS[n] / total_w
        sched.append((n, t0, d))
        t0 += d

    nframes = int(round(duration * fps))
    enc = None
    shots, shot_at = [], {}
    if args.storyboard:
        for n, a, d in sched:
            for frac in (0.3, 0.85):
                shot_at[int((a + d * frac) * fps)] = n
    else:
        out = args.out or spec.get("out")
        if not out:
            stamp = datetime.datetime.now().strftime("%Y-%m-%d %H.%M")
            name = spec.get("name", "Promo teaser")
            out = os.path.expanduser(f"~/Downloads/{name} {size.replace(':', 'x')} {int(duration)}s {stamp}.mp4")
        out = os.path.expanduser(out)
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        cmd = ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
               "-r", str(fps), "-i", "-"]
        # motion only: a silent track keeps players and platforms happy
        cmd += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
        cmd += ["-map", "0:v", "-map", "1:a", "-t", f"{duration:.3f}", "-c:v", "libx264", "-preset", "medium",
                "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out]
        enc = subprocess.Popen(cmd, stdin=subprocess.PIPE)

    canvas = np.zeros((H, W, 3), np.uint8)
    act, act_i, prev = None, -1, None
    try:
        for n in range(nframes):
            t = n / fps
            ctx.tg = t
            i = max(k for k, (_, a, _) in enumerate(sched) if t >= a - 1e-9)
            if i != act_i:
                if act:
                    prev = canvas.copy()
                    act.close()
                act_i = i
                ctx.act_name, ctx.act_t0 = sched[i][0], t
                ctx.cues.append({"t": round(t, 3), "act": sched[i][0], "type": "act_start",
                                 "note": f"{sched[i][0]} act begins"})
                act = ACTS[sched[i][0]](ctx, sched[i][2], prev)
            act.render(t - sched[i][1], canvas)
            if enc:
                enc.stdin.write(canvas.tobytes())
                if n % (fps * 2) == 0:
                    print(f"\r{sched[i][0]:8s} {t:5.1f}s / {duration:.0f}s", end="", file=sys.stderr, flush=True)
            elif n in shot_at:
                shots.append((shot_at[n], t, Image.fromarray(canvas.copy())))
    finally:
        if act:
            act.close()
        for s in list(ctx.open_sources):
            s.close()
    if enc:
        enc.stdin.close()
        if enc.wait() != 0:
            die("ffmpeg failed while encoding")
        print(f"\rSaved: {out}" + " " * 20)
        cues = sorted(ctx.cues, key=lambda c: c["t"])
        for c in cues:
            c["frame"] = int(round(c["t"] * fps))
        cue_path = os.path.splitext(out)[0] + ".cues.json"
        with open(cue_path, "w") as fh:
            json.dump({"video": os.path.basename(out), "duration": duration, "fps": fps, "width": W, "height": H,
                       "acts": [{"name": n, "start": round(a, 3), "end": round(a + d, 3)} for n, a, d in sched],
                       "cues": cues}, fh, indent=1)
        print(f"Cues:  {cue_path}")
    else:
        cols = 2
        rows = math.ceil(len(shots) / cols)
        cap = 26
        sheet = Image.new("RGB", (cols * W + (cols + 1) * 8, rows * (H + cap) + 8), (18, 18, 18))
        d = ImageDraw.Draw(sheet)
        for k, (name, t, im) in enumerate(shots):
            x = 8 + (k % cols) * (W + 8)
            y = 8 + (k // cols) * (H + cap)
            sheet.paste(im, (x, y))
            d.text((x, y + H + 5), f"{name}  {t:.1f}s", font=font("mono", 14), fill=(200, 200, 200))
        sheet.save(os.path.expanduser(args.storyboard))
        print(f"Storyboard: {args.storyboard}")


if __name__ == "__main__":
    main()
