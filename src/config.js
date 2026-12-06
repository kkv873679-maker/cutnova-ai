'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const AI_DIR = path.join(ROOT_DIR, 'ai');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
const OVERLAYS_DIR = path.join(DATA_DIR, 'overlays');
const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const SAMPLES_DIR = path.join(DATA_DIR, 'samples');
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const JOBS_TMP_DIR = path.join(process.env.TMPDIR || path.join(DATA_DIR, 'tmp'), 'cutnova-jobs');

for (const dir of [
  DATA_DIR,
  MEDIA_DIR,
  THUMBS_DIR,
  OVERLAYS_DIR,
  EXPORTS_DIR,
  PROJECTS_DIR,
  SAMPLES_DIR,
  JOBS_TMP_DIR,
]) {
  fs.mkdirSync(dir, { recursive: true });
}

const ASPECT_RATIOS = {
  '9:16': { label: '9:16 Reels', baseW: 720, baseH: 1280, hdW: 1080, hdH: 1920 },
  '16:9': { label: '16:9 YouTube', baseW: 1280, baseH: 720, hdW: 1920, hdH: 1080 },
  '1:1': { label: '1:1 Square', baseW: 720, baseH: 720, hdW: 1080, hdH: 1080 },
  '4:5': { label: '4:5 Post', baseW: 720, baseH: 900, hdW: 1080, hdH: 1350 },
};

const FILTER_PRESETS = {
  none: { label: 'Original', ffmpeg: '' },
  vivid: { label: 'Vivid', ffmpeg: 'eq=contrast=1.14:saturation=1.38:brightness=0.03' },
  warm: { label: 'Warm Sun', ffmpeg: 'eq=contrast=1.08:saturation=1.18,colorbalance=rs=0.09:gs=0.02:bs=-0.09' },
  cool: { label: 'Arctic', ffmpeg: 'eq=contrast=1.08:saturation=1.12,colorbalance=rs=-0.08:gs=0.01:bs=0.11' },
  cinema: { label: 'Teal & Gold', ffmpeg: 'eq=contrast=1.18:saturation=1.12,colorbalance=rs=0.06:bs=-0.06:rm=-0.04:bm=0.08,vignette=PI/5' },
  bw: { label: 'Noir B&W', ffmpeg: 'hue=s=0,eq=contrast=1.24:brightness=-0.02' },
  vhs: { label: 'Retro VHS', ffmpeg: 'eq=contrast=1.1:saturation=0.85,curves=blue=0/0.12 1/0.92,vignette=PI/4' },
  neon: { label: 'Cyber Neon', ffmpeg: 'eq=contrast=1.22:saturation=1.45,hue=h=12' },
};

const ALLOWED_XFADES = new Set([
  'cut',
  'fade',
  'wipeleft',
  'wiperight',
  'slideup',
  'slidedown',
  'smoothleft',
  'circleopen',
  'zoomin',
  'dissolve',
]);

function getTargetDimensions(aspectRatio = '9:16', resolution = '720p') {
  const ar = ASPECT_RATIOS[aspectRatio] || ASPECT_RATIOS['9:16'];
  const isHd = String(resolution).toLowerCase() === '1080p';
  return {
    width: isHd ? ar.hdW : ar.baseW,
    height: isHd ? ar.hdH : ar.baseH,
  };
}

function loadSettings() {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const raw = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
      return {
        geminiApiKey: typeof raw.geminiApiKey === 'string' ? raw.geminiApiKey : '',
        defaultAspect: raw.defaultAspect || '9:16',
        defaultResolution: raw.defaultResolution || '720p',
      };
    }
  } catch {
    // Ignore corrupt file and fall back cleanly
  }
  return {
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    defaultAspect: '9:16',
    defaultResolution: '720p',
  };
}

function saveSettings(partial) {
  const current = loadSettings();
  const next = {
    geminiApiKey:
      typeof partial.geminiApiKey === 'string'
        ? partial.geminiApiKey.trim()
        : current.geminiApiKey,
    defaultAspect: ASPECT_RATIOS[partial.defaultAspect] ? partial.defaultAspect : current.defaultAspect,
    defaultResolution: ['720p', '1080p'].includes(partial.defaultResolution)
      ? partial.defaultResolution
      : current.defaultResolution,
  };
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

function maskApiKey(key) {
  if (!key || key.length < 10) return key ? '****' : '';
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

module.exports = {
  ROOT_DIR,
  PUBLIC_DIR,
  AI_DIR,
  DATA_DIR,
  MEDIA_DIR,
  THUMBS_DIR,
  OVERLAYS_DIR,
  EXPORTS_DIR,
  PROJECTS_DIR,
  SAMPLES_DIR,
  SETTINGS_PATH,
  JOBS_TMP_DIR,
  ASPECT_RATIOS,
  FILTER_PRESETS,
  ALLOWED_XFADES,
  getTargetDimensions,
  loadSettings,
  saveSettings,
  maskApiKey,
};
