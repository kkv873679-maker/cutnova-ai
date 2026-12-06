#!/usr/bin/env python3
"""
CutNova Offline Local Motion & 2D Cartoon AI Video Generator.
Zero external API keys required: synthesizes multi-scene HD videos with PIL, NumPy & FFmpeg.
"""

import argparse
import json
import math
import os
import subprocess
import sys
import wave
import numpy as np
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


THEMES = {
    "neon_cyber": {
        "bg1": (10, 12, 28),
        "bg2": (38, 12, 68),
        "accent": (0, 229, 255),
        "accent2": (254, 44, 85),
        "text": (245, 252, 255),
        "fps": 24,
    },
    "cinema_gold": {
        "bg1": (16, 12, 10),
        "bg2": (52, 34, 14),
        "accent": (255, 198, 74),
        "accent2": (255, 118, 64),
        "text": (255, 248, 232),
        "fps": 24,
    },
    "cartoon_pappu": {
        "bg1": (25, 122, 224),
        "bg2": (132, 210, 255),
        "accent": (255, 214, 10),
        "accent2": (255, 68, 92),
        "text": (255, 255, 255),
        "fps": 24,
    },
    "product_promo": {
        "bg1": (14, 24, 34),
        "bg2": (22, 68, 86),
        "accent": (52, 245, 178),
        "accent2": (0, 196, 255),
        "text": (255, 255, 255),
        "fps": 24,
    },
}


def pick_font(text: str, size: int):
    has_deva = any("\u0900" <= c <= "\u097F" for c in (text or ""))
    paths = (DEVA_FONTS + LATIN_FONTS) if has_deva else (LATIN_FONTS + DEVA_FONTS)
    for p in paths:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, max(16, int(size)))
            except Exception:
                pass
    return ImageFont.load_default()


def wrap_lines(draw, text: str, font, max_w: int):
    lines = []
    for para in (text or "CutNova AI Reel").splitlines():
        cur = ""
        for w in para.split():
            trial = (cur + " " + w).strip()
            box = draw.textbbox((0, 0), trial, font=font)
            if cur and (box[2] - box[0]) > max_w:
                lines.append(cur)
                cur = w
            else:
                cur = trial
        if cur:
            lines.append(cur)
    return lines or ["CutNova AI"]


def make_gradient(width: int, height: int, c1, c2, phase: float):
    y = np.linspace(0.0, 1.0, height, dtype=np.float32)[:, None, None]
    shift = 0.08 * math.sin(phase)
    t = np.clip(y + shift, 0.0, 1.0)
    a = np.array(c1, dtype=np.float32).reshape(1, 1, 3)
    b = np.array(c2, dtype=np.float32).reshape(1, 1, 3)
    arr = (a * (1.0 - t) + b * t).astype(np.uint8)
    arr = np.broadcast_to(arr, (height, width, 3)).copy()
    return Image.fromarray(arr, mode="RGB")


def draw_cartoon_character(draw: ImageDraw.ImageDraw, cx: int, cy: int, scale: float, t: float, talk: bool):
    bob = int(math.sin(t * 6.0) * 8 * scale)
    cy += bob
    head_r = int(58 * scale)
    # Body / hoodie
    draw.rounded_rectangle(
        [cx - int(55 * scale), cy + int(40 * scale), cx + int(55 * scale), cy + int(175 * scale)],
        radius=int(26 * scale),
        fill=(254, 68, 92),
        outline=(20, 20, 28),
        width=max(2, int(4 * scale)),
    )
    # Head
    draw.ellipse(
        [cx - head_r, cy - head_r, cx + head_r, cy + head_r],
        fill=(255, 212, 174),
        outline=(20, 20, 28),
        width=max(2, int(4 * scale)),
    )
    # Spiky hair
    hair_pts = [
        (cx - head_r, cy - int(18 * scale)),
        (cx - int(35 * scale), cy - int(74 * scale)),
        (cx - int(6 * scale), cy - int(62 * scale)),
        (cx + int(18 * scale), cy - int(80 * scale)),
        (cx + int(45 * scale), cy - int(56 * scale)),
        (cx + head_r, cy - int(16 * scale)),
    ]
    draw.polygon(hair_pts, fill=(28, 30, 42))
    # Eyes (blink occasionally)
    blink = (t % 3.2) > 3.08
    ey = cy - int(10 * scale)
    for side in (-1, 1):
        ex = cx + side * int(22 * scale)
        if blink:
            draw.line([ex - int(10 * scale), ey, ex + int(10 * scale), ey], fill=(20, 20, 28), width=max(2, int(4 * scale)))
        else:
            r = int(12 * scale)
            draw.ellipse([ex - r, ey - r, ex + r, ey + r], fill=(255, 255, 255), outline=(20, 20, 28), width=max(1, int(3 * scale)))
            pr = int(5 * scale)
            px_off = int(math.sin(t * 2.0) * 3 * scale)
            draw.ellipse([ex - pr + px_off, ey - pr, ex + pr + px_off, ey + pr], fill=(20, 20, 28))
    # Mouth (animated talk)
    mw = int(18 * scale)
    mh = int((12 + 8 * abs(math.sin(t * 14.0))) * scale) if talk else int(6 * scale)
    my = cy + int(22 * scale)
    draw.rounded_rectangle([cx - mw, my - mh // 2, cx + mw, my + mh // 2], radius=int(6 * scale), fill=(185, 36, 48), outline=(20, 20, 28), width=2)


def generate_ambient_wav(wav_path: str, duration: float, upbeat: bool):
    sr = 44100
    n = int(sr * duration)
    tt = np.arange(n, dtype=np.float32) / sr
    bpm = 118.0 if upbeat else 92.0
    beat_pos = (tt * bpm / 60.0) % 1.0
    kick = np.sin(2.0 * np.pi * (55.0 + 95.0 * np.exp(-beat_pos * 18.0)) * tt) * np.exp(-beat_pos * 10.0)
    chord_freqs = [220.0, 277.18, 329.63, 440.0] if upbeat else [196.0, 246.94, 293.66]
    pad = sum(np.sin(2.0 * np.pi * f * tt) for f in chord_freqs) / len(chord_freqs)
    mix = 0.22 * kick + 0.14 * pad
    fade_n = min(int(sr * 0.4), n // 4)
    if fade_n > 0:
        mix[:fade_n] *= np.linspace(0.0, 1.0, fade_n)
        mix[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)
    pcm = np.clip(mix * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


def render_motion_video(prompt: str, scenes, theme_id: str, width: int, height: int, duration: float, out_path: str, include_audio: bool = True):
    theme = THEMES.get(theme_id, THEMES["neon_cyber"])
    fps = theme["fps"]
    total_frames = max(24, int(round(duration * fps)))
    scene_list = scenes if scenes else [prompt or "CutNova AI Video Studio"]
    n_scenes = len(scene_list)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp_wav = out_path + ".tmp.wav"
    if include_audio:
        generate_ambient_wav(tmp_wav, duration, upbeat=(theme_id in ("cartoon_pappu", "neon_cyber")))

    cmd = [
        "ffmpeg",
        "-y",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{width}x{height}",
        "-r",
        str(fps),
        "-i",
        "-",
    ]
    if include_audio and os.path.exists(tmp_wav):
        cmd += ["-i", tmp_wav, "-c:a", "aac", "-b:a", "128k"]
    cmd += [
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-shortest",
        out_path,
    ]

    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    scale = width / 720.0
    particles = [
        (
            ((i * 197) % 1000) / 1000.0,
            ((i * 353) % 1000) / 1000.0,
            6 + (i % 14),
            0.3 + (i % 5) * 0.14,
        )
        for i in range(18)
    ]

    try:
        for fi in range(total_frames):
            t = fi / float(fps)
            prog = fi / float(total_frames)
            s_idx = min(n_scenes - 1, int(prog * n_scenes))
            local_prog = (prog * n_scenes) - s_idx
            caption = str(scene_list[s_idx]).strip()

            img = make_gradient(width, height, theme["bg1"], theme["bg2"], t * 1.4 + s_idx)
            draw = ImageDraw.Draw(img, "RGBA")

            # Animated subtle cyber/promo grid or clouds
            if theme_id == "neon_cyber":
                step = int(72 * scale)
                off = int((t * 40) % step)
                for gx in range(0, width, step):
                    draw.line([(gx, 0), (gx, height)], fill=(0, 229, 255, 22), width=1)
                for gy in range(off, height, step):
                    draw.line([(0, gy), (width, gy)], fill=(254, 44, 85, 20), width=1)
            elif theme_id == "cartoon_pappu":
                # Rolling green ground + cheerful sun
                gy = int(height * 0.72)
                draw.rectangle([0, gy, width, height], fill=(46, 178, 92, 255))
                sun_x = int(width * 0.82)
                sun_y = int(height * 0.14)
                sr = int(42 * scale)
                draw.ellipse([sun_x - sr, sun_y - sr, sun_x + sr, sun_y + sr], fill=(255, 224, 72, 255))

            # Floating glowing particles
            for px0, py0, rad, spd in particles:
                px = int(((px0 + math.sin(t * spd + px0 * 6) * 0.06) % 1.0) * width)
                py = int(((py0 - t * spd * 0.18) % 1.0) * height)
                rr = int(rad * scale)
                col = (*theme["accent"], 55) if rad % 2 == 0 else (*theme["accent2"], 45)
                draw.ellipse([px - rr, py - rr, px + rr, py + rr], fill=col)

            # Theme hero focal graphics
            if theme_id == "cartoon_pappu":
                draw_cartoon_character(draw, width // 2, int(height * 0.45), scale * 1.35, t, talk=True)
            else:
                ring_r = int((115 + 14 * math.sin(t * 2.5)) * scale)
                cx, cy = width // 2, int(height * 0.36)
                draw.ellipse(
                    [cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r],
                    outline=(*theme["accent"], 120),
                    width=max(2, int(4 * scale)),
                )
                inner_r = int(ring_r * 0.72)
                draw.ellipse(
                    [cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r],
                    fill=(*theme["accent2"], 35),
                    outline=(*theme["accent2"], 150),
                    width=max(2, int(3 * scale)),
                )
                badge_font = pick_font("AI STUDIO", int(24 * scale))
                b_txt = f"SCENE {s_idx + 1}/{n_scenes}"
                bb = draw.textbbox((0, 0), b_txt, font=badge_font)
                draw.text((cx - (bb[2] - bb[0]) // 2, cy - (bb[3] - bb[1]) // 2), b_txt, font=badge_font, fill=theme["text"])

            # Kinetic caption card with smooth pop-in ease
            ease = min(1.0, local_prog / 0.18)
            slide_y = int((1.0 - ease) * 32 * scale)
            cap_font = pick_font(caption, int(42 * scale))
            lines = wrap_lines(draw, caption, cap_font, int(width * 0.80))
            line_h = int(52 * scale)
            card_h = len(lines) * line_h + int(38 * scale)
            card_w = int(width * 0.88)
            card_x0 = (width - card_w) // 2
            card_y0 = int(height * 0.64) + slide_y
            draw.rounded_rectangle(
                [card_x0, card_y0, card_x0 + card_w, card_y0 + card_h],
                radius=int(24 * scale),
                fill=(12, 15, 24, 210),
                outline=(*theme["accent"], 220),
                width=max(2, int(3 * scale)),
            )
            ty = card_y0 + int(18 * scale)
            for ln in lines:
                lb = draw.textbbox((0, 0), ln, font=cap_font)
                tx = width // 2 - (lb[2] - lb[0]) // 2
                draw.text((tx, ty), ln, font=cap_font, fill=theme["text"], stroke_width=2, stroke_fill=(0, 0, 0, 230))
                ty += line_h

            # Top progress bar
            bar_w = int(width * prog)
            draw.rectangle([0, 0, bar_w, max(4, int(6 * scale))], fill=(*theme["accent"], 240))

            proc.stdin.write(img.tobytes())
        proc.stdin.close()
        stderr = proc.stderr.read().decode("utf-8", errors="ignore")
        rc = proc.wait()
        if rc != 0:
            raise RuntimeError(f"ffmpeg failed ({rc}): {stderr[-300:]}")
    finally:
        if os.path.exists(tmp_wav):
            try:
                os.remove(tmp_wav)
            except OSError:
                pass


def main():
    parser = argparse.ArgumentParser(description="CutNova Offline Motion AI Generator")
    parser.add_argument("--prompt", default="CutNova AI Video")
    parser.add_argument("--scenes-json", default="[]")
    parser.add_argument("--theme", default="neon_cyber")
    parser.add_argument("--width", type=int, default=720)
    parser.add_argument("--height", type=int, default=1280)
    parser.add_argument("--duration", type=float, default=6.0)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    scenes = []
    try:
        parsed = json.loads(args.scenes_json)
        if isinstance(parsed, list):
            scenes = [str(x) for x in parsed if str(x).strip()]
    except Exception:
        scenes = []

    render_motion_video(
        prompt=args.prompt,
        scenes=scenes,
        theme_id=args.theme,
        width=args.width,
        height=args.height,
        duration=max(2.0, min(30.0, args.duration)),
        out_path=args.output,
    )
    print(json.dumps({"ok": True, "output": args.output}))


if __name__ == "__main__":
    main()
