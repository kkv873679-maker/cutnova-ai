'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {
  EXPORTS_DIR,
  MEDIA_DIR,
  PROJECTS_DIR,
  PUBLIC_DIR,
  SAMPLES_DIR,
  THUMBS_DIR,
} = require('./config');
const {
  ensureBuiltinSamples,
  extractThumbnail,
  extractWaveform,
  probeMedia,
} = require('./ffmpegRenderer');

const INDEX_PATH = path.join(MEDIA_DIR, 'index.json');
let builtinSamplesCache = [];

function readIndex() {
  try {
    if (fs.existsSync(INDEX_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // fallback empty
  }
  return [];
}

function writeIndex(items) {
  fs.writeFileSync(INDEX_PATH, JSON.stringify(items, null, 2));
}

async function initSamples() {
  builtinSamplesCache = await ensureBuiltinSamples(SAMPLES_DIR);
  for (const s of builtinSamplesCache) {
    if (!s.waveform) {
      s.waveform = await extractWaveform(s.filePath);
    }
  }
  return builtinSamplesCache;
}

function sanitizeFilename(rawName, fallbackExt = '.bin') {
  const base = path.basename(String(rawName || `asset_${Date.now()}`)).replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(base) || fallbackExt;
  const stem = path.basename(base, path.extname(base)).slice(0, 48) || 'clip';
  return `${stem}${ext.toLowerCase()}`;
}

async function registerMediaFile(filePath, displayName, source = 'upload') {
  const id = `m_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const safeName = sanitizeFilename(displayName || path.basename(filePath), path.extname(filePath));
  const destPath = path.join(MEDIA_DIR, `${id}_${safeName}`);
  if (path.resolve(filePath) !== path.resolve(destPath)) {
    fs.copyFileSync(filePath, destPath);
  }

  const probe = await probeMedia(destPath);
  let thumbUrl = null;
  if (probe.kind !== 'audio') {
    const thumbFile = `${id}.jpg`;
    const thumbPath = path.join(THUMBS_DIR, thumbFile);
    await extractThumbnail(destPath, thumbPath, probe.kind).catch(() => {});
    if (fs.existsSync(thumbPath)) thumbUrl = `/thumbs/${thumbFile}`;
  }

  let waveform = null;
  if (probe.kind === 'audio' || probe.hasAudio) {
    waveform = await extractWaveform(destPath);
  }

  const record = {
    id,
    name: displayName || safeName,
    fileName: path.basename(destPath),
    filePath: destPath,
    url: `/media/${path.basename(destPath)}`,
    thumbUrl,
    kind: probe.kind,
    duration: probe.duration,
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    hasAudio: probe.hasAudio,
    waveform,
    source,
    createdAt: new Date().toISOString(),
  };

  const items = readIndex();
  items.unshift(record);
  writeIndex(items);
  return record;
}

function readBundledPacks() {
  try {
    const manifestPath = path.join(PUBLIC_DIR, 'packs', 'manifest.json');
    if (!fs.existsSync(manifestPath)) return [];
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return (raw.items || []).map((item) => ({
      ...item,
      filePath: path.join(PUBLIC_DIR, item.url),
      url: item.url.startsWith('/') ? item.url : `/${item.url}`,
      thumbUrl: item.thumbUrl ? (item.thumbUrl.startsWith('/') ? item.thumbUrl : `/${item.thumbUrl}`) : null,
      isPack: true,
    })).filter((m) => fs.existsSync(m.filePath));
  } catch {
    return [];
  }
}

function listMedia() {
  const stored = readIndex().filter((m) => m.filePath && fs.existsSync(m.filePath));
  return [...stored, ...readBundledPacks(), ...builtinSamplesCache];
}

function resolveMediaById(id) {
  if (!id) return null;
  const all = listMedia();
  return all.find((m) => m.id === id) || null;
}

function deleteMedia(id) {
  const items = readIndex();
  const target = items.find((m) => m.id === id);
  if (!target) return false;
  const next = items.filter((m) => m.id !== id);
  writeIndex(next);
  try {
    if (target.filePath && fs.existsSync(target.filePath)) fs.unlinkSync(target.filePath);
    if (target.thumbUrl) {
      const tPath = path.join(THUMBS_DIR, path.basename(target.thumbUrl));
      if (fs.existsSync(tPath)) fs.unlinkSync(tPath);
    }
  } catch {
    // ignore cleanup error
  }
  return true;
}

function listProjects() {
  const files = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith('.json'));
  const projects = [];
  for (const f of files) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(PROJECTS_DIR, f), 'utf8'));
      projects.push(p);
    } catch {
      // skip bad json
    }
  }
  projects.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return projects;
}

function getProject(id) {
  const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) return null;
  const pPath = path.join(PROJECTS_DIR, `${safe}.json`);
  if (!fs.existsSync(pPath)) return null;
  return JSON.parse(fs.readFileSync(pPath, 'utf8'));
}

function saveProject(project) {
  const id = String(project.id || `proj_${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const now = new Date().toISOString();
  const data = {
    ...project,
    id,
    title: String(project.title || 'Untitled Edit').slice(0, 80),
    aspectRatio: project.aspectRatio || '9:16',
    resolution: project.resolution || '720p',
    bgMode: project.bgMode || 'fit',
    clips: Array.isArray(project.clips) ? project.clips : [],
    pips: Array.isArray(project.pips) ? project.pips : [],
    textLayers: Array.isArray(project.textLayers) ? project.textLayers : [],
    stickers: Array.isArray(project.stickers) ? project.stickers : [],
    audioTracks: Array.isArray(project.audioTracks) ? project.audioTracks : [],
    updatedAt: now,
    createdAt: project.createdAt || now,
  };
  fs.writeFileSync(path.join(PROJECTS_DIR, `${id}.json`), JSON.stringify(data, null, 2));
  return data;
}

function deleteProject(id) {
  const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const pPath = path.join(PROJECTS_DIR, `${safe}.json`);
  if (!fs.existsSync(pPath)) return false;
  fs.unlinkSync(pPath);
  return true;
}

function listExports() {
  if (!fs.existsSync(EXPORTS_DIR)) return [];
  return fs
    .readdirSync(EXPORTS_DIR)
    .filter((f) => f.endsWith('.mp4'))
    .map((f) => {
      const st = fs.statSync(path.join(EXPORTS_DIR, f));
      return {
        name: f,
        url: `/exports/${f}`,
        size: st.size,
        createdAt: st.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

module.exports = {
  initSamples,
  registerMediaFile,
  listMedia,
  resolveMediaById,
  deleteMedia,
  listProjects,
  getProject,
  saveProject,
  deleteProject,
  listExports,
  sanitizeFilename,
};
