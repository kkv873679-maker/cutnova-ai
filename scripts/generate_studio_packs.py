#!/usr/bin/env python3
"""
Generate CutNova CapCut-Pro Bundled Offline Studio Assets (~54 MB total):
- 6 real typography TTF fonts (Display, Serif, Script, Mono, Comic, Hindi Devanagari)
- 16 transparent graphic PNG sticker badges (CTA banners, comic words, glowing arrows)
- 10 looping 6s HD 720x1280 stock videos
- 4 looping green-screen / black-blend overlay VFX clips
- 16 full 30s Stereo 192kbps BGM studio tracks + 12 crisp Foley SFX WAVs
- public/packs/manifest.json + public/packs/stickers.json + public/packs/fonts.json
"""

import json
import math
import os
import shutil
import subprocess
import wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKS_DIR = os.path.join(ROOT, "public", "packs")
AUDIO_DIR = os.path.join(PACKS_DIR, "audio")
VIDEO_DIR = os.path.join(PACKS_DIR, "videos")
OVERLAY_DIR = os.path.join(PACKS_DIR, "overlays")
THUMBS_DIR = os.path.join(PACKS_DIR, "thumbs")
STICKER_DIR = os.path.join(PACKS_DIR, "stickers")
FONT_DIR = os.path.join(PACKS_DIR, "fonts")

for d in (AUDIO_DIR, VIDEO_DIR, OVERLAY_DIR, THUMBS_DIR, STICKER_DIR, FONT_DIR):
    os.makedirs(d, exist_ok=True)


def copy_fonts():
    font_map = [
        ("modern", "Modern Sans", "/system/fonts/Roboto-Regular.ttf", "Roboto-Regular.ttf"),
        ("serif", "Editorial Serif", "/system/fonts/NotoSerif-Bold.ttf", "NotoSerif-Bold.ttf"),
        ("script", "Vlog Script", "/system/fonts/DancingScript-Regular.ttf", "DancingScript-Regular.ttf"),
        ("mono", "Tech Mono", "/system/fonts/DroidSansMono.ttf", "DroidSansMono.ttf"),
        ("comic", "Comic Fun", "/system/fonts/ComingSoon.ttf", "ComingSoon.ttf"),
        ("hindi", "Hindi हिंदी", "/system/fonts/NotoSansDevanagari-VF.ttf", "NotoSansDevanagari-VF.ttf"),
    ]
    out = []
    for fid, label, src, fname in font_map:
        dst = os.path.join(FONT_DIR, fname)
        if os.path.exists(src):
            shutil.copy2(src, dst)
            out.append({"id": fid, "label": label, "file": fname, "url": f"packs/fonts/{fname}"})
    return out


def compute_waveform(samples: np.ndarray, buckets: int = 44):
    step = max(1, len(samples) // buckets)
    peaks = [float(np.max(np.abs(samples[i * step : (i + 1) * step]))) for i in range(buckets)]
    mx = max(peaks) or 1.0
    return [max(0.08, min(1.0, round(p / mx, 2))) for p in peaks]


def save_stereo_m4a(name_base: str, samples_l: np.ndarray, samples_r: np.ndarray, sr: int = 44100):
    wav_tmp = os.path.join(AUDIO_DIR, f"{name_base}.tmp.wav")
    m4a_out = os.path.join(AUDIO_DIR, f"{name_base}.m4a")
    stereo = np.column_stack([samples_l, samples_r]).reshape(-1)
    pcm = np.clip(stereo * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(wav_tmp, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    subprocess.run(
        ["ffmpeg", "-y", "-i", wav_tmp, "-c:a", "aac", "-b:a", "192k", m4a_out],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    os.remove(wav_tmp)
    return compute_waveform((samples_l + samples_r) * 0.5)


def save_wav(fname: str, mono: np.ndarray, sr: int = 44100):
    out = os.path.join(AUDIO_DIR, fname)
    pcm = np.clip(mono * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(out, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    return compute_waveform(mono)


def build_audio_library():
    sr = 44100
    dur = 30.0
    n = int(sr * dur)
    t = np.arange(n, dtype=np.float32) / sr
    rng = np.random.default_rng(42)
    noise = rng.uniform(-1, 1, n).astype(np.float32)

    bgm_specs = [
        ("pack_lofi", "Lo-Fi Study", 88, "Vlog", (220.0, 277.18, 329.63, 440.0), 0.12),
        ("pack_phonk", "Phonk Drift", 128, "Phonk", (55.0, 65.41, 73.42, 82.41), 0.35),
        ("pack_comedy", "Pappu Skit", 118, "Comedy", (392.0, 493.88, 587.33, 659.25), 0.22),
        ("pack_cinema", "Hero Rise", 80, "Cinema", (130.81, 164.81, 196.0, 261.63), 0.16),
        ("pack_vlog", "Sunny Vlog", 112, "Vlog", (293.66, 369.99, 440.0, 587.33), 0.18),
        ("pack_tech", "AI Tech Pulse", 120, "Tech", (246.94, 329.63, 493.88, 659.25), 0.24),
        ("pack_gym", "Dark Rage Beat", 136, "Phonk", (49.0, 58.27, 65.41, 98.0), 0.38),
        ("pack_hiphop", "Boom Bap 96", 96, "Pop", (196.0, 233.08, 293.66, 392.0), 0.26),
        ("pack_synth", "Night Synthwave", 108, "Tech", (164.81, 207.65, 246.94, 329.63), 0.22),
        ("pack_piano", "Emotional Keys", 76, "Cinema", (261.63, 311.13, 392.0, 523.25), 0.1),
        ("pack_suspense", "Mystery Drone", 70, "Cinema", (92.5, 110.0, 123.47, 138.59), 0.15),
        ("pack_dance", "Reel Pop Beat", 124, "Pop", (329.63, 415.30, 493.88, 659.25), 0.28),
        ("pack_gaming", "Cyber Arena", 140, "Phonk", (110.0, 146.83, 164.81, 220.0), 0.34),
        ("pack_chill", "Coffee Cafe", 94, "Vlog", (246.94, 311.13, 369.99, 493.88), 0.14),
        ("pack_rain", "Midnight Focus", 82, "Vlog", (196.0, 246.94, 293.66, 392.0), 0.12),
        ("pack_desi", "Desi Festival", 126, "Pop", (261.63, 293.66, 349.23, 392.0), 0.32),
    ]

    items = []
    for bid, title, bpm, cat, chord, drive in bgm_specs:
        bps = bpm / 60.0
        beat_p = (t * bps) % 1.0
        kick = np.sin(2 * np.pi * (46 + 100 * np.exp(-beat_p * 18)) * t) * np.exp(-beat_p * 9.5)
        hat = noise * np.exp(-((t * bps * 4) % 1.0) * 32) * (0.08 + drive * 0.2)
        step = ((t * bps * 2).astype(int)) % len(chord)
        freq = np.array([chord[i] for i in step], dtype=np.float32)
        mel_env = np.exp(-((t * bps * 2) % 1.0) * (7.0 if drive < 0.25 else 11.0))
        pad = sum(np.sin(2 * np.pi * f * t) for f in chord) / len(chord)
        lead = np.tanh((1.0 + drive * 3.0) * np.sin(2 * np.pi * freq * t)) * mel_env
        left = np.tanh(0.45 * kick + 0.25 * lead + 0.22 * pad + hat)
        right = np.tanh(0.45 * kick + 0.25 * np.roll(lead, 180) + 0.22 * np.roll(pad, 310) + hat)
        fade_n = int(sr * 0.5)
        env = np.ones(n, dtype=np.float32)
        env[:fade_n] = np.linspace(0, 1, fade_n)
        env[-fade_n:] = np.linspace(1, 0, fade_n)
        wf = save_stereo_m4a(bid, left * env, right * env, sr)
        items.append({
            "id": bid,
            "name": title,
            "kind": "audio",
            "duration": dur,
            "bpm": bpm,
            "category": cat,
            "url": f"packs/audio/{bid}.m4a",
            "waveform": wf,
        })

    sfx_specs = [
        ("sfx_whoosh", "Whoosh Soft", 1.2, lambda x: np.convolve(np.random.default_rng(1).uniform(-1, 1, len(x)), np.ones(16)/16, "same") * np.sin(np.pi * x / 1.2) * 0.65),
        ("sfx_whoosh_fast", "Whoosh Fast", 0.55, lambda x: np.convolve(np.random.default_rng(2).uniform(-1, 1, len(x)), np.ones(10)/10, "same") * np.sin(np.pi * x / 0.55) * 0.75),
        ("sfx_pop", "Bubble Pop", 0.35, lambda x: np.sin(2 * np.pi * (320 + 620 * np.exp(-x * 20)) * x) * np.exp(-x * 14) * 0.7),
        ("sfx_boing", "Cartoon Boing", 0.9, lambda x: np.sin(2 * np.pi * (180 + 140 * np.sin(18 * x)) * x) * np.exp(-x * 3.5) * 0.65),
        ("sfx_bassdrop", "Bass Drop", 1.8, lambda x: np.sin(2 * np.pi * (150 * np.exp(-x * 2.0) + 34) * x) * np.exp(-x * 1.9) * 0.8),
        ("sfx_ding", "Sparkle Ding", 0.9, lambda x: (np.sin(2 * np.pi * 1046.5 * x) + 0.5 * np.sin(2 * np.pi * 1567.98 * x)) * np.exp(-x * 4.8) * 0.55),
        ("sfx_shutter", "Camera Click", 0.3, lambda x: np.random.default_rng(5).uniform(-1, 1, len(x)) * (np.exp(-x * 45) + np.exp(-np.abs(x - 0.11) * 55)) * 0.7),
        ("sfx_ching", "Cash Register", 0.8, lambda x: (np.sin(2 * np.pi * 1318 * x) + np.sin(2 * np.pi * 1760 * np.maximum(0, x - 0.09))) * np.exp(-x * 5) * 0.45),
        ("sfx_glitch", "Glitch Zap", 0.5, lambda x: np.sign(np.sin(2 * np.pi * (95 + 600 * ((x * 25) % 1)) * x)) * np.exp(-x * 6) * 0.55),
        ("sfx_boom", "Vine Thud", 1.1, lambda x: np.tanh(3 * np.sin(2 * np.pi * (85 * np.exp(-x * 5) + 32) * x)) * np.exp(-x * 4.5) * 0.85),
        ("sfx_laser", "Laser Pew", 0.45, lambda x: np.sin(2 * np.pi * (1400 * np.exp(-x * 8)) * x) * np.exp(-x * 6) * 0.6),
        ("sfx_riser", "Tension Riser", 2.2, lambda x: np.sin(2 * np.pi * (120 + 680 * (x / 2.2) ** 2) * x) * (x / 2.2) * 0.55),
    ]
    for sid, name, sdur, fn in sfx_specs:
        tx = np.arange(int(sr * sdur), dtype=np.float32) / sr
        sig = np.asarray(fn(tx), dtype=np.float32)
        wf = save_wav(f"{sid}.wav", sig, sr)
        items.append({"id": sid, "name": name, "kind": "audio", "duration": sdur, "category": "SFX", "url": f"packs/audio/{sid}.wav", "waveform": wf})

    return items


def build_graphic_stickers():
    stickers = [
        ("stk_sub", "▶ SUBSCRIBE", "Social", (254, 44, 85, 255), (255, 255, 255, 255), (255, 255, 255, 240)),
        ("stk_like", "👍 LIKE & SHARE", "Social", (0, 140, 255, 255), (255, 255, 255, 255), (0, 229, 255, 255)),
        ("stk_follow", "+ FOLLOW ME", "Social", (18, 22, 32, 245), (0, 229, 255, 255), (0, 229, 255, 255)),
        ("stk_verified", "✓ VERIFIED CREATOR", "Social", (14, 155, 245, 255), (255, 255, 255, 255), (255, 255, 255, 240)),
        ("stk_sale50", "🔥 50% OFF SALE", "Promo", (255, 68, 0, 255), (255, 236, 179, 255), (255, 214, 10, 255)),
        ("stk_newdrop", "✨ NEW ARRIVAL", "Promo", (130, 50, 255, 255), (255, 255, 255, 255), (0, 229, 255, 255)),
        ("stk_limited", "⏰ LIMITED TIME", "Promo", (220, 28, 60, 255), (255, 255, 255, 255), (255, 200, 50, 255)),
        ("stk_bestprice", "💯 BEST PRICE", "Promo", (16, 185, 110, 255), (255, 255, 255, 255), (255, 255, 255, 220)),
        ("stk_pow", "💥 POW!!", "Comic", (255, 214, 10, 255), (220, 20, 45, 255), (20, 20, 28, 255)),
        ("stk_omg", "⚡ OMG!!", "Comic", (0, 229, 255, 255), (12, 16, 26, 255), (254, 44, 85, 255)),
        ("stk_wait", "👀 WAIT FOR END", "Trending", (16, 18, 28, 245), (255, 214, 10, 255), (255, 214, 10, 255)),
        ("stk_breaking", "🔴 BREAKING NEWS", "Trending", (215, 18, 36, 255), (255, 255, 255, 255), (255, 255, 255, 255)),
        ("stk_rec", "● REC HD 60FPS", "Camera", (15, 18, 22, 210), (254, 44, 85, 255), (255, 255, 255, 180)),
        ("stk_part2", "NEXT PART ▶", "Trending", (0, 229, 255, 255), (5, 8, 14, 255), (255, 255, 255, 255)),
        ("stk_100", "★ ★ ★ ★ ★ TOP", "Promo", (255, 180, 20, 255), (18, 14, 10, 255), (255, 255, 255, 240)),
        ("stk_linkbio", "⬇ LINK IN BIO", "Social", (254, 44, 85, 255), (255, 255, 255, 255), (0, 229, 255, 255)),
    ]

    font = ImageFont.truetype("/system/fonts/Roboto-Regular.ttf", 48)
    out = []
    for sid, label, cat, bg, fg, border in stickers:
        img = Image.new("RGBA", (540, 180), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        d.rounded_rectangle([14, 20, 526, 160], radius=34, fill=bg, outline=border, width=6)
        bb = d.textbbox((0, 0), label, font=font)
        tx = 270 - (bb[2] - bb[0]) // 2
        ty = 90 - (bb[3] - bb[1]) // 2 - bb[1] // 2
        d.text((tx, ty), label, font=font, fill=fg)
        fname = f"{sid}.png"
        img.save(os.path.join(STICKER_DIR, fname), "PNG")
        out.append({"id": sid, "name": label, "category": cat, "url": f"packs/stickers/{fname}"})
    return out


def render_hd_clip(spec: dict):
    w, h = 720, 1280
    fps = 24
    dur = float(spec.get("dur", 6.0))
    n_frames = int(fps * dur)
    sub_dir = OVERLAY_DIR if spec.get("isOverlay") else VIDEO_DIR
    out_mp4 = os.path.join(sub_dir, spec["file"])
    out_jpg = os.path.join(THUMBS_DIR, spec["thumb"])

    proc = subprocess.Popen(
        [
            "ffmpeg", "-y", "-f", "rawvideo", "-vcodec", "rawvideo",
            "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
            "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "4500k",
            "-minrate", "3400k", "-maxrate", "5200k", "-bufsize", "9000k", "-pix_fmt", "yuv420p", out_mp4,
        ],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    y_lin = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    c1 = np.array(spec["c1"], dtype=np.float32).reshape(1, 1, 3)
    c2 = np.array(spec["c2"], dtype=np.float32).reshape(1, 1, 3)
    rng = np.random.default_rng(hash(spec["id"]) & 0xFFFF)
    pts = [(float(rng.random()), float(rng.random()), int(10 + rng.random() * 28), float(0.6 + rng.random())) for _ in range(28)]
    font_ov = ImageFont.truetype("/system/fonts/Roboto-Regular.ttf", 44)

    for fi in range(n_frames):
        ang = 2 * math.pi * fi / float(n_frames)
        t_mix = np.clip(y_lin + 0.08 * math.sin(ang), 0.0, 1.0)
        bg = (c1 * (1.0 - t_mix) + c2 * t_mix).astype(np.uint8)
        arr = np.broadcast_to(bg, (h, w, 3)).copy()
        img = Image.fromarray(arr, mode="RGB")
        draw = ImageDraw.Draw(img, "RGBA")

        mode = spec["mode"]
        if mode == "grid":
            for gx in range(0, w, 72):
                draw.line([(gx, 0), (gx, h)], fill=(0, 229, 255, 45), width=2)
            off = int((fi / n_frames) * 72)
            for gy in range(off, h, 72):
                draw.line([(0, gy), (w, gy)], fill=(254, 44, 85, 40), width=2)
        elif mode == "speedlines":
            cx, cy = w // 2, h // 2
            for k in range(28):
                th = (k / 28.0) * 2 * math.pi + ang * 0.5
                r0 = 140 + ((k * 43 + fi * 12) % 240)
                draw.line([(cx + math.cos(th) * r0, cy + math.sin(th) * r0), (cx + math.cos(th) * 820, cy + math.sin(th) * 820)], fill=(255, 255, 255, 95), width=4)
        elif mode == "comic":
            draw.rectangle([0, int(h * 0.74), w, h], fill=(48, 178, 92, 255))
            draw.ellipse([w - 150, 50, w - 30, 170], fill=(255, 226, 60, 255))
        elif mode == "green_sub":
            pop = min(1.0, (fi % 48) / 14.0)
            by = int(h * 0.72 + (1.0 - pop) * 90)
            draw.rounded_rectangle([90, by, w - 90, by + 110], radius=28, fill=(254, 44, 85, 255), outline=(255, 255, 255, 255), width=5)
            draw.text((w // 2 - 145, by + 30), "▶ SUBSCRIBE", font=font_ov, fill=(255, 255, 255, 255))
        elif mode == "green_boom":
            rad = int(80 + ((fi % 36) / 36.0) * 260)
            draw.ellipse([w // 2 - rad, h // 2 - rad, w // 2 + rad, h // 2 + rad], outline=(255, 214, 10, 255), width=16)
            draw.text((w // 2 - 90, h // 2 - 24), "💥 BOOM!", font=font_ov, fill=(255, 255, 255, 255))
        elif mode == "vhs_noise":
            for y in range(0, h, 8):
                draw.line([(0, y), (w, y)], fill=(255, 255, 255, 24), width=1)
            draw.text((40, 60), f"▶ PLAY  12:{fi%60:02d}", font=font_ov, fill=(255, 255, 255, 220))

        if mode not in ("green_sub", "green_boom"):
            for x0, y0, rad, spd in pts:
                px = int(((x0 + 0.06 * math.sin(ang * spd + x0 * 6)) % 1.0) * w)
                py = int(((y0 - (fi / float(n_frames)) * spd) % 1.0) * h)
                draw.ellipse([px - rad, py - rad, px + rad, py + rad], fill=(*spec["accent"], 72))

        if fi == 18:
            img.resize((216, 384)).save(out_jpg, "JPEG", quality=84)
        proc.stdin.write(img.tobytes())

    proc.stdin.close()
    proc.wait()
    rel = f"packs/{'overlays' if spec.get('isOverlay') else 'videos'}/{spec['file']}"
    return {
        "id": spec["id"],
        "name": spec["name"],
        "kind": "video",
        "duration": dur,
        "width": w,
        "height": h,
        "hasAudio": False,
        "isOverlay": bool(spec.get("isOverlay")),
        "chromaGreen": bool(spec.get("chromaGreen")),
        "url": rel,
        "thumbUrl": f"packs/thumbs/{spec['thumb']}",
        "category": spec.get("cat", "Stock"),
    }


def main():
    fonts = copy_fonts()
    stickers = build_graphic_stickers()
    audio_items = build_audio_library()

    video_specs = [
        {"id": "stock_neon", "name": "Cyber Neon Grid", "file": "bg_neon_grid.mp4", "thumb": "bg_neon_grid.jpg", "c1": (10, 14, 34), "c2": (44, 10, 74), "accent": (0, 229, 255), "mode": "grid", "dur": 6.0, "cat": "Cyber"},
        {"id": "stock_gold", "name": "Cinema Gold Bokeh", "file": "bg_gold_bokeh.mp4", "thumb": "bg_gold_bokeh.jpg", "c1": (18, 12, 8), "c2": (78, 44, 14), "accent": (255, 196, 70), "mode": "bokeh", "dur": 6.0, "cat": "Cinema"},
        {"id": "stock_comic", "name": "2D Cartoon Stage", "file": "bg_comic_sky.mp4", "thumb": "bg_comic_sky.jpg", "c1": (36, 136, 232), "c2": (146, 216, 255), "accent": (255, 255, 255), "mode": "comic", "dur": 6.0, "cat": "Cartoon"},
        {"id": "stock_minimal", "name": "Obsidian Glow", "file": "bg_minimal_dark.mp4", "thumb": "bg_minimal_dark.jpg", "c1": (10, 14, 22), "c2": (24, 52, 74), "accent": (56, 240, 180), "mode": "bokeh", "dur": 6.0, "cat": "Minimal"},
        {"id": "stock_fire", "name": "Ember Sparks", "file": "bg_fire_sparks.mp4", "thumb": "bg_fire_sparks.jpg", "c1": (26, 8, 6), "c2": (96, 24, 10), "accent": (255, 145, 20), "mode": "bokeh", "dur": 6.0, "cat": "Action"},
        {"id": "stock_aurora", "name": "Aurora Mist", "file": "bg_aurora_wave.mp4", "thumb": "bg_aurora_wave.jpg", "c1": (8, 28, 36), "c2": (44, 16, 72), "accent": (72, 245, 190), "mode": "bokeh", "dur": 6.0, "cat": "Aesthetic"},
        {"id": "stock_anime", "name": "Anime Speed Lines", "file": "bg_speed_anime.mp4", "thumb": "bg_speed_anime.jpg", "c1": (18, 20, 42), "c2": (85, 22, 66), "accent": (255, 255, 255), "mode": "speedlines", "dur": 6.0, "cat": "Action"},
        {"id": "stock_sunset", "name": "Synthwave Sunset", "file": "bg_sunset_palm.mp4", "thumb": "bg_sunset_palm.jpg", "c1": (48, 12, 68), "c2": (210, 68, 92), "accent": (255, 200, 65), "mode": "grid", "dur": 6.0, "cat": "Retro"},
        {"id": "stock_party", "name": "Confetti Glow", "file": "bg_confetti_party.mp4", "thumb": "bg_confetti_party.jpg", "c1": (22, 10, 38), "c2": (18, 64, 98), "accent": (254, 44, 85), "mode": "bokeh", "dur": 7.0, "cat": "Party"},
        {"id": "stock_tech", "name": "Studio Blue Pulse", "file": "bg_matrix_tech.mp4", "thumb": "bg_matrix_tech.jpg", "c1": (6, 16, 32), "c2": (12, 48, 86), "accent": (0, 229, 255), "mode": "grid", "dur": 7.0, "cat": "Tech"},
        {"id": "stock_nebula", "name": "Cosmic Nebula", "file": "bg_cosmic_nebula.mp4", "thumb": "bg_cosmic_nebula.jpg", "c1": (18, 6, 46), "c2": (110, 22, 128), "accent": (180, 110, 255), "mode": "bokeh", "dur": 8.0, "cat": "Aesthetic"},
        {"id": "stock_rgb", "name": "Studio RGB Sweep", "file": "bg_studio_rgb.mp4", "thumb": "bg_studio_rgb.jpg", "c1": (10, 20, 48), "c2": (128, 18, 72), "accent": (0, 240, 255), "mode": "speedlines", "dur": 8.0, "cat": "Cyber"},
        {"id": "stock_paper", "name": "Warm Cream Desk", "file": "bg_paper_sketch.mp4", "thumb": "bg_paper_sketch.jpg", "c1": (236, 224, 198), "c2": (210, 190, 158), "accent": (254, 44, 85), "mode": "bokeh", "dur": 8.0, "cat": "Minimal"},
        {"id": "stock_emerald", "name": "Emerald Matrix", "file": "bg_emerald_matrix.mp4", "thumb": "bg_emerald_matrix.jpg", "c1": (4, 24, 16), "c2": (14, 74, 48), "accent": (34, 211, 122), "mode": "grid", "dur": 8.0, "cat": "Tech"},
        {"id": "stock_violet", "name": "Violet Dream", "file": "bg_violet_dream.mp4", "thumb": "bg_violet_dream.jpg", "c1": (30, 8, 56), "c2": (86, 26, 134), "accent": (255, 170, 43), "mode": "bokeh", "dur": 8.0, "cat": "Aesthetic"},
        # 4 True Overlays (Green Screen & Black Sparkle/VHS)
        {"id": "ov_green_sub", "name": "Subscribe Bar (Green)", "file": "ov_green_subscribe.mp4", "thumb": "ov_green_sub.jpg", "c1": (24, 168, 50), "c2": (24, 168, 50), "accent": (24, 168, 50), "mode": "green_sub", "dur": 4.0, "isOverlay": True, "chromaGreen": True, "cat": "GreenScreen"},
        {"id": "ov_green_boom", "name": "Comic Blast (Green)", "file": "ov_green_explosion.mp4", "thumb": "ov_green_boom.jpg", "c1": (24, 168, 50), "c2": (24, 168, 50), "accent": (24, 168, 50), "mode": "green_boom", "dur": 3.0, "isOverlay": True, "chromaGreen": True, "cat": "GreenScreen"},
        {"id": "ov_snow_sparkle", "name": "Snow Shimmer FX", "file": "ov_snow_sparkle.mp4", "thumb": "ov_snow_sparkle.jpg", "c1": (0, 0, 0), "c2": (0, 0, 0), "accent": (240, 250, 255), "mode": "bokeh", "dur": 5.0, "isOverlay": True, "chromaGreen": False, "cat": "OverlayFX"},
        {"id": "ov_vhs_noise", "name": "VHS Play Overlay", "file": "ov_vhs_noise.mp4", "thumb": "ov_vhs_noise.jpg", "c1": (12, 12, 16), "c2": (18, 18, 22), "accent": (255, 255, 255), "mode": "vhs_noise", "dur": 5.0, "isOverlay": True, "chromaGreen": False, "cat": "OverlayFX"},
    ]

    video_items = [render_hd_clip(s) for s in video_specs]
    manifest = {
        "version": "3.0",
        "items": video_items + audio_items,
        "stickers": stickers,
        "fonts": fonts,
    }
    with open(os.path.join(PACKS_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(json.dumps({"ok": True, "videos": len(video_items), "audio": len(audio_items), "stickers": len(stickers), "fonts": len(fonts)}))


if __name__ == "__main__":
    main()
