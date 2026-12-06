# CutNova AI Studio

CapCut-style Mobile Video Editor + Gemini Interactions AI Video Studio + Local Offline Motion AI Generator.

## Features
- **Multi-Track CapCut Timeline (`V1`, `PIP`, `Text`, `Stickers`, `Audio`)**: Scrubbing, left/right trim handles, scissors split at playhead, undo/redo, zoom.
- **Video & Filter Tools**: Speed `0.25x–3x`, Reverse, Flip, Rotate `90°`, Mute/Volume, LUT presets (`Vivid`, `Warm`, `Arctic`, `TealGold`, `B&W`, `VHS`, `Neon`), Brightness/Contrast/Saturation, Transitions (`Cut`, `Fade`, `Wipe`, `Slide`, `Zoom`, `Dissolve`), Chroma Green Screen on PIP overlays, Aspect Ratios (`9:16`, `16:9`, `1:1`, `4:5`) + Blur Background.
- **Audio & Voiceover**: Built-in BGM & SFX beats, live browser Mic Voiceover recorder, multi-track fade in/out & volume mixing.
- **AI Studio**:
  - **Local Motion AI (Free, Offline)**: Instant multi-scene HD animated reels & 2D cartoon reels via Python PIL + NumPy + FFmpeg.
  - **Google Gemini Interactions API** (user enters `GEMINI_API_KEY` in ⚙️ Settings):
    - `gemini-3.8-flash` (1-Click Hinglish/Hindi/English AI Reel Director + Auto-Captions)
    - `gemini-omni-1.1-flash` (Text-to-Video, First/Last Frame transitions, AI Video Restyle & Extend)
    - `gemini-3.1-flash-image` (AI Image generation)
    - `gemini-3.8-flash-tts` (Expressive AI Voiceover)

## Commands
```bash
pnpm start              # Starts web studio at http://127.0.0.1:4600
pnpm test               # Runs end-to-end server, Local AI & FFmpeg export tests
bash android/build-apk.sh # Builds signed APK at dist/CutNovaAI-v1.0.0.apk
```
