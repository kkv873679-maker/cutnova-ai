'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { startServer } = require('../server');
const { probeMedia } = require('../src/ffmpegRenderer');
const { EXPORTS_DIR, MEDIA_DIR } = require('../src/config');

let server;
let baseUrl;

test.before(async () => {
  server = await startServer(0);
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function api(p, opts) {
  const res = await fetch(`${baseUrl}${p}`, opts);
  const data = await res.json();
  return { status: res.status, data };
}

test('health, settings, and built-in samples work cleanly', async () => {
  const h = await api('/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.ok, true);

  const m = await api('/api/media');
  assert.equal(m.status, 200);
  assert.ok(m.data.items.some((x) => x.id === 'sample_lofi'));
  assert.ok(m.data.items.some((x) => x.id === 'pack_phonk'));
  assert.ok(m.data.items.some((x) => x.id === 'stock_neon'));

  const d = await api('/api/ai/director', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: 'Pappu exam comedy reel', language: 'Hinglish', duration: 9, engine: 'local' }),
  });
  assert.equal(d.status, 200);
  assert.ok(Array.isArray(d.data.plan.scenes) && d.data.plan.scenes.length >= 3);
});

test('Local Motion AI generates real MP4 and full FFmpeg pipeline exports edited MP4', async () => {
  // 1. Generate Local Motion AI video clip (cartoon_pappu with Hindi/Hinglish text)
  const gen = await api('/api/ai/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: 'Exam tension hai bhai!',
      scenes: ['Exam ka din aa gaya 😱', 'Sab yaad hai bas pen kharab 🖊️', 'CutNova AI ne bacha liya! 🚀'],
      engine: 'local',
      theme: 'cartoon_pappu',
      duration: 4,
      aspectRatio: '9:16',
    }),
  });
  assert.equal(gen.status, 202);
  let media;
  for (let i = 0; i < 60; i++) {
    const j = await api(`/api/jobs/${gen.data.jobId}`);
    if (j.data.job.status === 'completed') {
      media = j.data.job.result.media;
      break;
    }
    if (j.data.job.status === 'failed') {
      throw new Error(`AI generation failed: ${j.data.job.error}`);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  assert.ok(media && media.id, 'Generated AI media record should exist');

  // 2. Build edited multi-track project (split into 2 clips + fade transition + neon text + sticker + BGM + vivid filter)
  const project = {
    title: 'Smoke Test Reel',
    aspectRatio: '9:16',
    resolution: '720p',
    bgMode: 'fit',
    vfx: 'letterbox',
    clips: [
      {
        id: 'c1',
        mediaId: media.id,
        name: 'Clip 1',
        inSec: 0,
        duration: 2.0,
        speed: 1,
        volume: 1,
        muted: false,
        filter: 'vivid',
        brightness: 0.02,
        contrast: 1.05,
        saturation: 1.15,
        flipH: false,
        rotate: 0,
        reverse: false,
        transition: 'cut',
      },
      {
        id: 'c2',
        mediaId: media.id,
        name: 'Clip 2',
        inSec: 2.0,
        duration: 2.0,
        speed: 1.25,
        volume: 0.9,
        muted: false,
        filter: 'cinema',
        flipH: true,
        rotate: 0,
        reverse: false,
        transition: 'wipeleft',
        transDur: 0.35,
      },
    ],
    pips: [
      {
        id: 'p1',
        mediaId: 'ov_green_sub',
        name: 'Subscribe Overlay',
        start: 0.1,
        duration: 2.0,
        x: 0.5,
        y: 0.72,
        scale: 0.65,
        chromaGreen: true,
        opacity: 0.95,
      },
    ],
    textLayers: [
      {
        id: 't1',
        text: 'नमस्ते CutNova 🔥',
        start: 0.2,
        end: 3.1,
        x: 0.5,
        y: 0.16,
        fontSize: 44,
        fontFamily: 'serif',
        scale: 1,
        color: '#ffffff',
        style: 'karaoke',
      },
    ],
    stickers: [
      {
        id: 's1',
        text: '▶ SUBSCRIBE',
        imageUrl: 'packs/stickers/stk_sub.png',
        start: 0.4,
        end: 2.6,
        x: 0.5,
        y: 0.42,
        scale: 0.9,
      },
    ],
    audioTracks: [
      {
        id: 'a1',
        mediaId: 'sample_lofi',
        name: 'Chill Lo-Fi Beat',
        start: 0,
        inSec: 0,
        duration: 3.2,
        volume: 0.45,
        fadeIn: true,
        fadeOut: true,
      },
    ],
  };

  const exp = await api('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project }),
  });
  assert.equal(exp.status, 202);

  let exportOut;
  for (let i = 0; i < 60; i++) {
    const j = await api(`/api/jobs/${exp.data.jobId}`);
    if (j.data.job.status === 'completed') {
      exportOut = j.data.job.result;
      break;
    }
    if (j.data.job.status === 'failed') {
      throw new Error(`Export failed: ${j.data.job.error}`);
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  assert.ok(exportOut && exportOut.url);
  const exportedFile = path.join(EXPORTS_DIR, exportOut.name);
  assert.ok(fs.existsSync(exportedFile));
  const probed = await probeMedia(exportedFile);
  assert.equal(probed.kind, 'video');
  assert.equal(probed.width, 720);
  assert.equal(probed.height, 1280);
  assert.equal(probed.hasAudio, true);
  assert.ok(probed.duration >= 2.8);

  // Clean up test output media so user starts clean (keeping sample output optional or leave clean)
  await api(`/api/media/${media.id}`, { method: 'DELETE' });
  fs.rmSync(exportedFile, { force: true });
});
