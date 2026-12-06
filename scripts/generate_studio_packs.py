#!/usr/bin/env python3
"""
Generate CutNova Pro bundled studio assets (audio beats, SFX, looping HD stock backgrounds, manifest.json)
into public/packs/ so Web, GitHub Pages, Local Server, and APK all share real offline-ready studio packs.
"""

import json
import math
import os
import subprocess
import wave
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKS_DIR = os.path.join(ROOT, "public", "packs")
AUDIO_DIR = os.path.join(PACKS_DIR, "audio")
VIDEO_DIR = os.path.join(PACKS_DIR, "videos")
THUMBS_DIR = os.path.join(PACKS_DIR, "thumbs")

for d in (AUDIO_DIR, VIDEO_DIR, THUMBS_DIR):
    os.makedirs(d, exist_ok=True)


def write_wav_and_encode(wav_path: str, m4a_path: str, samples: np.ndarray, sr: int = 44100):
    pcm = np.clip(samples * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    if m4a_path:
        subprocess.run(
            ["ffmpeg", "-y", "-i", wav_path, "-c:a", "aac", "-b:a", "128k", m4a_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        os.remove(wav_path)
    return compute_waveform(samples)


def compute_waveform(samples: np.ndarray, buckets: int = 40):
    step = max(1, len(samples) // buckets)
    peaks = []
    for i in range(buckets):
        seg = np.abs(samples[i * step : (i + 1) * step])
        peaks.append(float(np.max(seg)) if len(seg) else 0.1)
    mx = max(peaks) or 1.0
    return [max(0.08, min(1.0, round(p / mx, 2))) for p in peaks]


def synth_beats():
    sr = 44100
    items = []

    # 1. Lo-Fi Chill (14s)
    dur = 14.0
    t = np.arange(int(sr * dur), dtype=np.float32) / sr
    bar_t = t % 2.0
    chords = [
        (261.63, 329.63, 392.0, 493.88),
        (220.0, 261.63, 329.63, 392.0),
        (174.61, 220.0, 261.63, 349.23),
        (196.0, 246.94, 293.66, 392.0),
    ]
    chord_sig = np.zeros_like(t)
    for idx, ch in enumerate(chords):
        mask = ((t // 2.0).astype(int) % 4) == idx
        env = np.exp(-bar_t * 1.1)
        chord_sig[mask] = sum(np.sin(2 * np.pi * f * t[mask]) for f in ch) / 4.0 * env[mask]
    beat = (t * 90.0 / 60.0) % 1.0
    kick = np.sin(2 * np.pi * (48 + 90 * np.exp(-beat * 18)) * t) * np.exp(-beat * 10)
    snare = np.random.default_rng(7).uniform(-1, 1, len(t)).astype(np.float32) * np.exp(-(((t * 90 / 60 - 0.5) % 1.0) * 28)) * 0.22
    mix = 0.35 * chord_sig + 0.38 * kick + snare
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "tmp.wav"), os.path.join(AUDIO_DIR, "bgm_lofi.m4a"), mix, sr)
    items.append({"id": "pack_lofi", "name": "Lo-Fi Chill", "kind": "audio", "duration": dur, "url": "packs/audio/bgm_lofi.m4a", "waveform": wf, "bpm": 90, "category": "bgm"})

    # 2. Phonk / Reel Trap (14s, punchy 128 BPM)
    t = np.arange(int(sr * dur), dtype=np.float32) / sr
    beat = (t * 128.0 / 60.0) % 1.0
    sub = np.sin(2 * np.pi * (44 + 120 * np.exp(-beat * 20)) * t) * np.exp(-beat * 7.5)
    cowbell_notes = [587.33, 587.33, 698.46, 587.33, 523.25, 493.88, 523.25, 587.33]
    step_idx = ((t * 128.0 / 60.0 * 2).astype(int)) % len(cowbell_notes)
    f_arr = np.array([cowbell_notes[i] for i in step_idx], dtype=np.float32)
    step_env = np.exp(-((t * 128.0 / 60.0 * 2) % 1.0) * 12)
    lead = np.tanh(2.2 * np.sin(2 * np.pi * f_arr * t)) * step_env * 0.25
    hats = np.random.default_rng(19).uniform(-1, 1, len(t)).astype(np.float32) * np.exp(-((t * 128 / 60 * 4) % 1.0) * 35) * 0.14
    mix = 0.5 * sub + lead + hats
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "tmp.wav"), os.path.join(AUDIO_DIR, "bgm_phonk.m4a"), mix, sr)
    items.append({"id": "pack_phonk", "name": "Phonk Drift 128", "kind": "audio", "duration": dur, "url": "packs/audio/bgm_phonk.m4a", "waveform": wf, "bpm": 128, "category": "bgm"})

    # 3. Comedy Pappu Bounce (12s, playful 116 BPM)
    dur_c = 12.0
    tc = np.arange(int(sr * dur_c), dtype=np.float32) / sr
    notes = [392.0, 493.88, 587.33, 493.88, 659.25, 587.33, 493.88, 440.0]
    idx = ((tc * 116.0 / 60.0 * 2).astype(int)) % len(notes)
    fn = np.array([notes[i] for i in idx], dtype=np.float32)
    env = np.exp(-((tc * 116.0 / 60.0 * 2) % 1.0) * 9.0)
    pluck = np.sin(2 * np.pi * fn * tc + 0.4 * np.sin(2 * np.pi * fn * 2 * tc)) * env * 0.34
    bbeat = (tc * 116.0 / 60.0) % 1.0
    bkick = np.sin(2 * np.pi * (62 + 80 * np.exp(-bbeat * 16)) * tc) * np.exp(-bbeat * 11) * 0.3
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "tmp.wav"), os.path.join(AUDIO_DIR, "bgm_comedy.m4a"), pluck + bkick, sr)
    items.append({"id": "pack_comedy", "name": "Comedy Bounce", "kind": "audio", "duration": dur_c, "url": "packs/audio/bgm_comedy.m4a", "waveform": wf, "bpm": 116, "category": "bgm"})

    # 4. Cinematic Pad (14s)
    t = np.arange(int(sr * dur), dtype=np.float32) / sr
    pad = (np.sin(2 * np.pi * 130.81 * t) + 0.7 * np.sin(2 * np.pi * 196.0 * t) + 0.6 * np.sin(2 * np.pi * 246.94 * t)) / 3.0
    swell = 0.55 + 0.45 * np.sin(2 * np.pi * t / 4.0)
    mix = pad * swell * 0.38
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "tmp.wav"), os.path.join(AUDIO_DIR, "bgm_cinema.m4a"), mix, sr)
    items.append({"id": "pack_cinema", "name": "Cinematic Horizon", "kind": "audio", "duration": dur, "url": "packs/audio/bgm_cinema.m4a", "waveform": wf, "bpm": 80, "category": "bgm"})

    # 5-8. Pro SFX Pack
    # Whoosh
    tw = np.arange(int(sr * 1.1), dtype=np.float32) / sr
    whoosh = np.convolve(np.random.default_rng(3).uniform(-1, 1, len(tw)).astype(np.float32), np.ones(18, dtype=np.float32) / 18.0, mode="same")
    whoosh *= np.sin(np.pi * tw / 1.1) ** 1.6 * 0.65
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "sfx_whoosh.wav"), None, whoosh, sr)
    items.append({"id": "sfx_whoosh", "name": "SFX Whoosh", "kind": "audio", "duration": 1.1, "url": "packs/audio/sfx_whoosh.wav", "waveform": wf, "category": "sfx"})

    # Pop
    tp = np.arange(int(sr * 0.35), dtype=np.float32) / sr
    pop = np.sin(2 * np.pi * (320 + 640 * np.exp(-tp * 22)) * tp) * np.exp(-tp * 15) * 0.6
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "sfx_pop.wav"), None, pop, sr)
    items.append({"id": "sfx_pop", "name": "SFX Pop", "kind": "audio", "duration": 0.35, "url": "packs/audio/sfx_pop.wav", "waveform": wf, "category": "sfx"})

    # Bass Drop
    tb = np.arange(int(sr * 1.5), dtype=np.float32) / sr
    drop = np.sin(2 * np.pi * (140 * np.exp(-tb * 2.2) + 34) * tb) * np.exp(-tb * 2.4) * 0.72
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "sfx_bassdrop.wav"), None, drop, sr)
    items.append({"id": "sfx_bassdrop", "name": "SFX Bass Drop", "kind": "audio", "duration": 1.5, "url": "packs/audio/sfx_bassdrop.wav", "waveform": wf, "category": "sfx"})

    # Sparkle Ding
    td = np.arange(int(sr * 0.8), dtype=np.float32) / sr
    ding = (np.sin(2 * np.pi * 1046.5 * td) + 0.5 * np.sin(2 * np.pi * 1567.98 * td)) * np.exp(-td * 5.2) * 0.45
    wf = write_wav_and_encode(os.path.join(AUDIO_DIR, "sfx_ding.wav"), None, ding, sr)
    items.append({"id": "sfx_ding", "name": "SFX Sparkle Ding", "kind": "audio", "duration": 0.8, "url": "packs/audio/sfx_ding.wav", "waveform": wf, "category": "sfx"})

    return items


def render_stock_loop(spec: dict):
    w, h = 540, 960
    fps = 24
    dur = 4.0
    n_frames = int(fps * dur)
    out_mp4 = os.path.join(VIDEO_DIR, spec["file"])
    out_jpg = os.path.join(THUMBS_DIR, spec["thumb"])

    proc = subprocess.Popen(
        [
            "ffmpeg", "-y", "-f", "rawvideo", "-vcodec", "rawvideo",
            "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
            "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p", out_mp4,
        ],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    y_lin = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
    c1 = np.array(spec["c1"], dtype=np.float32).reshape(1, 1, 3)
    c2 = np.array(spec["c2"], dtype=np.float32).reshape(1, 1, 3)
    orbs = [(0.2 + ((i * 0.23) % 0.7), (i * 0.37) % 1.0, 18 + (i % 5) * 14, i) for i in range(14)]

    for fi in range(n_frames):
        ang = 2 * math.pi * fi / float(n_frames)
        t_mix = np.clip(y_lin + 0.08 * math.sin(ang), 0.0, 1.0)
        bg = (c1 * (1.0 - t_mix) + c2 * t_mix).astype(np.uint8)
        arr = np.broadcast_to(bg, (h, w, 3)).copy()
        img = Image.fromarray(arr, mode="RGB")
        draw = ImageDraw.Draw(img, "RGBA")

        if spec["mode"] == "grid":
            for gx in range(0, w, 60):
                draw.line([(gx, 0), (gx, h)], fill=(0, 229, 255, 32), width=1)
            off = int((fi / n_frames) * 60)
            for gy in range(off, h, 60):
                draw.line([(0, gy), (w, gy)], fill=(254, 44, 85, 32), width=1)
        elif spec["mode"] == "comic":
            draw.rectangle([0, int(h * 0.75), w, h], fill=(50, 180, 95, 255))
            draw.ellipse([w - 110, 40, w - 30, 120], fill=(255, 224, 65, 255))

        for x0, y0, rad, idx in orbs:
            px = int(((x0 + 0.06 * math.sin(ang + idx)) % 1.0) * w)
            py = int(((y0 - fi / float(n_frames)) % 1.0) * h)
            draw.ellipse([px - rad, py - rad, px + rad, py + rad], fill=(*spec["accent"], 46))

        if fi == 12:
            img.resize((180, 320)).save(out_jpg, "JPEG", quality=82)
        proc.stdin.write(img.tobytes())

    proc.stdin.close()
    proc.wait()
    return {
        "id": spec["id"],
        "name": spec["name"],
        "kind": "video",
        "duration": dur,
        "width": w,
        "height": h,
        "hasAudio": False,
        "url": f"packs/videos/{spec['file']}",
        "thumbUrl": f"packs/thumbs/{spec['thumb']}",
        "category": "stock",
    }


def main():
    audio_items = synth_beats()
    video_specs = [
        {"id": "stock_neon", "name": "Neon Cyber Loop", "file": "bg_neon_grid.mp4", "thumb": "bg_neon_grid.jpg", "c1": (10, 14, 34), "c2": (44, 10, 74), "accent": (0, 229, 255), "mode": "grid"},
        {"id": "stock_gold", "name": "Cinematic Gold Bokeh", "file": "bg_gold_bokeh.mp4", "thumb": "bg_gold_bokeh.jpg", "c1": (18, 12, 8), "c2": (70, 42, 16), "accent": (255, 196, 70), "mode": "bokeh"},
        {"id": "stock_comic", "name": "2D Comic Stage", "file": "bg_comic_sky.mp4", "thumb": "bg_comic_sky.jpg", "c1": (36, 136, 232), "c2": (146, 216, 255), "accent": (255, 255, 255), "mode": "comic"},
        {"id": "stock_minimal", "name": "Obsidian Glow", "file": "bg_minimal_dark.mp4", "thumb": "bg_minimal_dark.jpg", "c1": (12, 14, 20), "c2": (24, 48, 66), "accent": (56, 240, 180), "mode": "bokeh"},
    ]
    video_items = [render_stock_loop(s) for s in video_specs]
    manifest = {"version": "2.0", "items": video_items + audio_items}
    with open(os.path.join(PACKS_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(json.dumps({"ok": True, "count": len(manifest["items"])}))


if __name__ == "__main__":
    main()
