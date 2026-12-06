#!/usr/bin/env python3
"""Render transparent RGBA PNG overlays (text, captions, badges, stickers) for FFmpeg compositing."""

import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont

LATIN_FONTS = [
    "/system/fonts/Roboto-Regular.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
]
DEVA_FONTS = [
    "/system/fonts/NotoSansDevanagari-VF.ttf",
    "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf",
]


def has_devanagari(text: str) -> bool:
    return any("\u0900" <= ch <= "\u097F" for ch in (text or ""))


def pick_font(text: str, size: int):
    candidates = (DEVA_FONTS + LATIN_FONTS) if has_devanagari(text) else (LATIN_FONTS + DEVA_FONTS)
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, max(14, int(size)))
            except Exception:
                pass
    return ImageFont.load_default()


def parse_color(hex_str: str, alpha: int = 255):
    if not hex_str or not isinstance(hex_str, str):
        return (255, 255, 255, alpha)
    h = hex_str.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) == 6:
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)
    if len(h) == 8:
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(h[6:8], 16))
    return (255, 255, 255, alpha)


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int):
    lines = []
    for raw_line in (text or "").splitlines() or [""]:
        words = raw_line.split(" ")
        cur = ""
        for w in words:
            trial = (cur + " " + w).strip()
            bbox = draw.textbbox((0, 0), trial, font=font)
            if cur and (bbox[2] - bbox[0]) > max_width:
                lines.append(cur)
                cur = w
            else:
                cur = trial
        if cur or not lines:
            lines.append(cur)
    return lines


def render_item_png(item: dict, width: int, height: int, out_path: str):
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    text = str(item.get("text") or "").strip()
    if not text:
        img.save(out_path, "PNG")
        return

    kind = item.get("kind", "text")
    style_preset = item.get("style", "bold")
    scale = float(item.get("scale", 1.0))
    base_size = float(item.get("fontSize", 46 if kind == "text" else 74)) * (width / 720.0) * scale
    font = pick_font(text, int(base_size))

    nx = float(item.get("x", 0.5))
    ny = float(item.get("y", 0.78 if kind == "text" else 0.35))
    cx = int(max(0.05, min(0.95, nx)) * width)
    cy = int(max(0.05, min(0.95, ny)) * height)

    lines = wrap_text(draw, text, font, int(width * 0.84))
    line_boxes = [draw.textbbox((0, 0), ln, font=font) for ln in lines]
    line_heights = [max(int(base_size * 1.15), b[3] - b[1]) for b in line_boxes]
    gap = int(base_size * 0.25)
    total_h = sum(line_heights) + gap * max(0, len(lines) - 1)
    max_w = max((b[2] - b[0] for b in line_boxes), default=100)

    pad_x = int(base_size * 0.55)
    pad_y = int(base_size * 0.35)
    box_x0 = max(12, cx - max_w // 2 - pad_x)
    box_y0 = max(12, cy - total_h // 2 - pad_y)
    box_x1 = min(width - 12, box_x0 + max_w + pad_x * 2)
    box_y1 = min(height - 12, box_y0 + total_h + pad_y * 2)

    bg_color = item.get("bgColor") or ""
    if kind == "text":
        if style_preset == "box" or bg_color:
            fill_rgba = parse_color(bg_color or "#000000", 205)
            draw.rounded_rectangle([box_x0, box_y0, box_x1, box_y1], radius=int(base_size * 0.35), fill=fill_rgba)
        elif style_preset == "neon":
            draw.rounded_rectangle(
                [box_x0, box_y0, box_x1, box_y1],
                radius=int(base_size * 0.4),
                fill=(10, 14, 24, 175),
                outline=(0, 229, 255, 245),
                width=max(2, int(width / 240)),
            )
        elif style_preset == "karaoke":
            draw.rounded_rectangle(
                [box_x0, box_y0, box_x1, box_y1],
                radius=int(base_size * 0.3),
                fill=(254, 44, 85, 225),
            )

    fg_rgba = parse_color(item.get("color") or ("#00f0ff" if style_preset == "neon" else "#ffffff"), 255)
    stroke_rgba = (0, 0, 0, 240)
    stroke_w = max(2, int(base_size * 0.08)) if kind == "text" else max(1, int(base_size * 0.04))

    y_cur = box_y0 + pad_y
    for idx, ln in enumerate(lines):
        b = line_boxes[idx]
        lw = b[2] - b[0]
        tx = cx - lw // 2 - b[0]
        ty = y_cur - b[1]
        if kind == "sticker":
            draw.text((tx, ty), ln, font=font, fill=fg_rgba)
        else:
            draw.text(
                (tx, ty),
                ln,
                font=font,
                fill=fg_rgba,
                stroke_width=stroke_w,
                stroke_fill=stroke_rgba,
            )
        y_cur += line_heights[idx] + gap

    img.save(out_path, "PNG")


def main():
    if len(sys.argv) < 2:
        print("Usage: render_overlay.py <spec.json>", file=sys.stderr)
        sys.exit(2)
    with open(sys.argv[1], "r", encoding="utf-8") as f:
        spec = json.load(f)
    width = int(spec["width"])
    height = int(spec["height"])
    for item in spec.get("items", []):
        render_item_png(item, width, height, item["outPath"])
    print(json.dumps({"ok": True, "count": len(spec.get("items", []))}))


if __name__ == "__main__":
    main()
