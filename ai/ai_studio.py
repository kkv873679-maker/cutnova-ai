#!/usr/bin/env python3
"""
CutNova AI Studio Worker — Official Google Gemini Interactions API (google-genai SDK).
Reads GEMINI_API_KEY strictly from environment variable; redacts secrets in logs/errors.
"""

import argparse
import base64
import json
import mimetypes
import os
import re
import subprocess
import sys
import time
from google import genai
from google.genai import errors, types

MODEL_TEXT = "gemini-3.8-flash"
MODEL_VIDEO = "gemini-omni-1.1-flash"
MODEL_IMAGE = "gemini-3.1-flash-image"
MODEL_TTS = "gemini-3.8-flash-tts"
MODEL_TRANSCRIBE = "gemini-3.5-transcribe"


def sanitize_error(err) -> str:
    msg = str(err or "")
    key = os.environ.get("GEMINI_API_KEY", "")
    if key and len(key) >= 8:
        msg = msg.replace(key, "[REDACTED_KEY]")
    msg = re.sub(r"AIza[0-9A-Za-z_\-]{25,}", "[REDACTED_KEY]", msg)
    msg = re.sub(r"AQ\.[0-9A-Za-z_\-]{18,}", "[REDACTED_KEY]", msg)
    msg = re.sub(r"([?&](?:key|api_key|apiKey|token)=)[^&\s\"']+", r"\1[REDACTED]", msg)
    msg = re.sub(r"\s+", " ", msg).strip()
    return msg[:450]


def make_client(timeout_s: int = 300):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured. Open AI Settings to add your Google AI Studio key.")
    return genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(api_version="v1beta", timeout=timeout_s * 1000),
    )


def upload_and_wait(client, local_path: str):
    mime_type, _ = mimetypes.guess_type(local_path)
    ext = os.path.splitext(local_path)[1].lower()
    mime_map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".mp4": "video/mp4",
        ".wav": "audio/wav",
        ".mp3": "audio/mpeg",
    }
    mime = mime_map.get(ext) or mime_type or "application/octet-stream"
    cfg = types.UploadFileConfig(display_name=os.path.basename(local_path), mime_type=mime)
    file_obj = client.files.upload(file=local_path, config=cfg)
    for _ in range(60):
        cur = client.files.get(name=file_obj.name)
        st = getattr(cur.state, "name", str(cur.state))
        if st == "ACTIVE":
            return cur.uri.split("?")[0], cur.mime_type or mime
        if st == "FAILED":
            raise RuntimeError(f"Gemini file processing failed for {os.path.basename(local_path)}")
        time.sleep(2.5)
    raise TimeoutError("Timed out waiting for uploaded asset to become ACTIVE")


def cmd_test_key():
    client = make_client(30)
    res = client.interactions.create(
        model=MODEL_TEXT,
        input="Reply with exactly OK.",
    )
    return {"ok": True, "reply": (res.output_text or "OK").strip(), "model": MODEL_TEXT}


def cmd_director(args):
    client = make_client(60)
    prompt_text = f"""You are CutNova AI Video Director. Create a short vertical/social reel plan in JSON for:
Topic: {args.prompt}
Language style: {args.language}
Target duration: {args.duration} seconds
Visual style: {args.theme}

Return STRICT JSON only (no markdown fences) matching:
{{
  "title": "short title",
  "hook": "punchy 4-7 word opening hook",
  "bgmMood": "upbeat|lofi|cinematic|comedy",
  "scenes": [
    {{
      "caption": "short display caption for screen (<=10 words)",
      "voiceover": "spoken line in {args.language}",
      "visualPrompt": "vivid cinematic visual description for video AI",
      "duration": 3
    }}
  ]
}}
Create 3 to 5 scenes whose durations add up to ~{args.duration}s."""
    res = client.interactions.create(model=MODEL_TEXT, input=prompt_text)
    raw = (res.output_text or "").strip()
    m = re.search(r"\{[\s\S]*\}", raw)
    if not m:
        raise RuntimeError("AI Director returned invalid JSON format")
    plan = json.loads(m.group(0))
    return {"ok": True, "plan": plan, "model": MODEL_TEXT}


def cmd_generate_video(args):
    client = make_client(int(args.timeout or 600))
    aspect = args.aspect_ratio if args.aspect_ratio in ("16:9", "9:16") else "9:16"
    dur_val = max(3, min(10, int(round(float(args.duration or 5)))))
    resolution = args.resolution if args.resolution in ("360p", "720p", "1080p") else "720p"

    input_parts = []
    prompt_text = args.prompt.strip()

    f_uri = None
    f_mime = None
    if args.first_frame and os.path.exists(args.first_frame):
        f_uri, f_mime = upload_and_wait(client, args.first_frame)
        input_parts.append({"type": "image", "uri": f_uri, "mime_type": f_mime})
        if "<FIRST_FRAME>" not in prompt_text:
            prompt_text = f"<FIRST_FRAME> {prompt_text}"

    if args.last_frame and os.path.exists(args.last_frame):
        if not args.first_frame:
            raise ValueError("last-frame requires first-frame")
        l_uri, l_mime = upload_and_wait(client, args.last_frame)
        input_parts.append({"type": "image", "uri": l_uri, "mime_type": l_mime})
        if "<LAST_FRAME>" not in prompt_text:
            prompt_text = prompt_text.replace("<FIRST_FRAME>", "<FIRST_FRAME> <LAST_FRAME>", 1)

    source_vid = args.edit_video or args.extend_video
    if source_vid and os.path.exists(source_vid):
        upload_src = source_vid
        stripped_tmp = None
        try:
            if args.strip_audio:
                stripped_tmp = source_vid + ".noaudio.mp4"
                subprocess.run(
                    ["ffmpeg", "-y", "-i", source_vid, "-t", "10", "-c:v", "copy", "-an", stripped_tmp],
                    check=True,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                upload_src = stripped_tmp
            v_uri, v_mime = upload_and_wait(client, upload_src)
            input_parts.append({"type": "video", "uri": v_uri, "mime_type": v_mime})
            if "[# Sources" not in prompt_text:
                prompt_text = f"[# Sources <VIDEO_0>@Video1] {prompt_text}"
        finally:
            if stripped_tmp and os.path.exists(stripped_tmp):
                os.remove(stripped_tmp)

    input_parts.append({"type": "text", "text": prompt_text})

    video_cfg = {
        "type": "video",
        "delivery": "uri",
        "duration": f"{dur_val}s",
        "resolution": resolution,
    }
    if not args.extend_video:
        video_cfg["aspect_ratio"] = aspect

    kwargs = {
        "model": MODEL_VIDEO,
        "input": input_parts,
        "response_format": video_cfg,
    }
    if args.extend_video:
        kwargs["generation_config"] = {"video_config": {"task": "extend"}}
    elif args.edit_video:
        kwargs["generation_config"] = {"video_config": {"task": "edit"}}

    interaction = client.interactions.create(**kwargs)
    out_vid = getattr(interaction, "output_video", None)
    if not out_vid or not getattr(out_vid, "uri", None):
        raise RuntimeError("No video output returned by Gemini Omni model (check prompt/region restrictions)")

    video_bytes = client.files.download(file=out_vid.uri)
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    with open(args.output, "wb") as f:
        f.write(video_bytes)

    return {
        "ok": True,
        "output": args.output,
        "interactionId": getattr(interaction, "id", None),
        "model": MODEL_VIDEO,
    }


def cmd_generate_image(args):
    client = make_client(120)
    interaction = client.interactions.create(
        model=MODEL_IMAGE,
        input=args.prompt,
    )
    out_img = getattr(interaction, "output_image", None)
    if not out_img or not getattr(out_img, "data", None):
        raise RuntimeError("No image returned by Gemini Image model")
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    with open(args.output, "wb") as f:
        f.write(base64.b64decode(out_img.data))
    return {"ok": True, "output": args.output, "model": MODEL_IMAGE}


def cmd_tts(args):
    client = make_client(120)
    voice = args.voice or "Kore"
    style = args.style or "expressive and natural"
    interaction = client.interactions.create(
        model=MODEL_TTS,
        input=[{
            "type": "user_input",
            "content": [{
                "type": "text",
                "text": args.text,
                "annotations": [{
                    "type": "speech_metadata",
                    "style": style,
                }],
            }],
        }],
        response_format={"type": "audio"},
        generation_config={
            "speech_config": [{"voice": voice}],
        },
    )
    out_aud = getattr(interaction, "output_audio", None)
    if not out_aud or not getattr(out_aud, "data", None):
        raise RuntimeError("No audio output returned by Gemini TTS")
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    with open(args.output, "wb") as f:
        f.write(base64.b64decode(out_aud.data))
    return {"ok": True, "output": args.output, "model": MODEL_TTS}


def cmd_transcribe(args):
    client = make_client(120)
    tmp_wav = args.source + ".cap.wav"
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", args.source, "-vn", "-ac", "1", "-ar", "16000", "-t", "90", tmp_wav],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        uri, mime = upload_and_wait(client, tmp_wav)
        res = client.interactions.create(
            model=MODEL_TEXT,
            input=[
                {"type": "audio", "uri": uri, "mime_type": mime},
                {
                    "type": "text",
                    "text": (
                        "Transcribe the speech and split into short CapCut subtitle phrases (2-5 words each). "
                        'Return STRICT JSON array only: [{"start":0.0,"end":1.8,"text":"..."}]'
                    ),
                },
            ],
        )
        raw = (res.output_text or "").strip()
        m = re.search(r"\[[\s\S]*\]", raw)
        items = json.loads(m.group(0)) if m else []
        return {"ok": True, "captions": items, "model": MODEL_TEXT}
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def main():
    parser = argparse.ArgumentParser(description="CutNova AI Studio Gemini Worker")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("test-key")

    p_dir = sub.add_parser("director")
    p_dir.add_argument("--prompt", required=True)
    p_dir.add_argument("--language", default="Hinglish")
    p_dir.add_argument("--duration", type=int, default=12)
    p_dir.add_argument("--theme", default="neon_cyber")

    p_vid = sub.add_parser("generate-video")
    p_vid.add_argument("--prompt", required=True)
    p_vid.add_argument("--aspect-ratio", default="9:16")
    p_vid.add_argument("--duration", default="5")
    p_vid.add_argument("--resolution", default="720p")
    p_vid.add_argument("--first-frame")
    p_vid.add_argument("--last-frame")
    p_vid.add_argument("--edit-video")
    p_vid.add_argument("--extend-video")
    p_vid.add_argument("--strip-audio", action="store_true")
    p_vid.add_argument("--timeout", default="600")
    p_vid.add_argument("--output", required=True)

    p_img = sub.add_parser("generate-image")
    p_img.add_argument("--prompt", required=True)
    p_img.add_argument("--output", required=True)

    p_tts = sub.add_parser("tts")
    p_tts.add_argument("--text", required=True)
    p_tts.add_argument("--voice", default="Kore")
    p_tts.add_argument("--style", default="expressive and energetic")
    p_tts.add_argument("--output", required=True)

    p_tr = sub.add_parser("transcribe")
    p_tr.add_argument("--source", required=True)

    args = parser.parse_args()
    try:
        if args.cmd == "test-key":
            out = cmd_test_key()
        elif args.cmd == "director":
            out = cmd_director(args)
        elif args.cmd == "generate-video":
            out = cmd_generate_video(args)
        elif args.cmd == "generate-image":
            out = cmd_generate_image(args)
        elif args.cmd == "tts":
            out = cmd_tts(args)
        elif args.cmd == "transcribe":
            out = cmd_transcribe(args)
        else:
            raise ValueError("Unknown command")
        print(json.dumps(out))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": sanitize_error(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
