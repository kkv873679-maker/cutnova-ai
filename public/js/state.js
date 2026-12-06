export const ASPECT_DIMS = {
  '9:16': { w: 360, h: 640 },
  '16:9': { w: 640, h: 360 },
  '1:1': { w: 480, h: 480 },
  '4:5': { w: 400, h: 500 },
};

export const FILTER_CSS = {
  none: '',
  vivid: 'contrast(1.14) saturate(1.38) brightness(1.03)',
  warm: 'contrast(1.08) saturate(1.18) sepia(0.18)',
  cool: 'contrast(1.08) saturate(1.12) hue-rotate(10deg)',
  cinema: 'contrast(1.18) saturate(1.12) sepia(0.12)',
  bw: 'grayscale(1) contrast(1.24)',
  vhs: 'contrast(1.1) saturate(0.85) sepia(0.24)',
  neon: 'contrast(1.22) saturate(1.45) hue-rotate(14deg)',
};

export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

export function makeEmptyProject(title = 'My AI Reel') {
  return {
    id: uid('proj'),
    title,
    aspectRatio: '9:16',
    resolution: '720p',
    bgMode: 'fit',
    vfx: 'none',
    clips: [],
    pips: [],
    textLayers: [],
    stickers: [],
    audioTracks: [],
  };
}

export const store = {
  project: makeEmptyProject(),
  mediaLibrary: [],
  mediaMap: new Map(),
  stickerLibrary: [],
  fontLibrary: [],
  selected: null, // { type: 'clip'|'pip'|'text'|'sticker'|'audio', id }
  menuLevel: 'root', // 'root'|'edit'|'audio'|'text'|'ai'|'pip'
  activeParam: '',
  muteAll: false,
  playhead: 0,
  isPlaying: false,
  pxPerSec: 46,
  undoStack: [],
  redoStack: [],
};

export function syncMediaLibrary(items) {
  const merged = new Map();
  for (const m of store.mediaLibrary) merged.set(m.id, m);
  for (const m of items) merged.set(m.id, m);
  store.mediaLibrary = Array.from(merged.values());
  store.mediaMap = merged;
}

export function addMediaItem(item) {
  store.mediaMap.set(item.id, item);
  const idx = store.mediaLibrary.findIndex((x) => x.id === item.id);
  if (idx >= 0) store.mediaLibrary[idx] = item;
  else store.mediaLibrary.unshift(item);
}

export function snapshotUndo() {
  store.undoStack.push(JSON.stringify(store.project));
  if (store.undoStack.length > 35) store.undoStack.shift();
  store.redoStack = [];
}

export function undoProject() {
  if (store.undoStack.length === 0) return false;
  store.redoStack.push(JSON.stringify(store.project));
  store.project = JSON.parse(store.undoStack.pop());
  store.selected = null;
  return true;
}

export function redoProject() {
  if (store.redoStack.length === 0) return false;
  store.undoStack.push(JSON.stringify(store.project));
  store.project = JSON.parse(store.redoStack.pop());
  store.selected = null;
  return true;
}

export function getClipEffectiveDuration(clip) {
  const spd = Math.max(0.25, Math.min(4, Number(clip.speed || 1)));
  return Math.max(0.25, Number(clip.duration || 3) / spd);
}

export function getV1Ranges(project = store.project) {
  let cursor = 0;
  return project.clips.map((clip, index) => {
    const dur = getClipEffectiveDuration(clip);
    const range = { clip, index, start: cursor, end: cursor + dur, dur };
    cursor += dur;
    return range;
  });
}

export function getTotalDuration(project = store.project) {
  let maxEnd = getV1Ranges(project).reduce((mx, r) => Math.max(mx, r.end), 0);
  for (const p of project.pips) maxEnd = Math.max(maxEnd, (p.start || 0) + (p.duration || 3));
  for (const t of project.textLayers) maxEnd = Math.max(maxEnd, Number(t.end || 0));
  for (const s of project.stickers) maxEnd = Math.max(maxEnd, Number(s.end || 0));
  for (const a of project.audioTracks) maxEnd = Math.max(maxEnd, (a.start || 0) + (a.duration || 3));
  return Math.max(0.1, Number(maxEnd.toFixed(2)));
}

export function fmtTime(sec) {
  const s = Math.max(0, Number(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function findSelectedItem() {
  if (!store.selected) return null;
  const { type, id } = store.selected;
  if (type === 'clip') return store.project.clips.find((x) => x.id === id) || null;
  if (type === 'pip') return store.project.pips.find((x) => x.id === id) || null;
  if (type === 'text') return store.project.textLayers.find((x) => x.id === id) || null;
  if (type === 'sticker') return store.project.stickers.find((x) => x.id === id) || null;
  if (type === 'audio') return store.project.audioTracks.find((x) => x.id === id) || null;
  return null;
}

export function addClipFromMedia(media) {
  snapshotUndo();
  const clip = {
    id: uid('clip'),
    mediaId: media.id,
    name: media.name,
    inSec: 0,
    duration: media.kind === 'image' ? 4 : Math.max(0.5, Number(media.duration || 4)),
    speed: 1,
    volume: 1,
    muted: false,
    filter: 'none',
    brightness: 0,
    contrast: 1,
    saturation: 1,
    flipH: false,
    rotate: 0,
    reverse: false,
    transition: 'cut',
    transDur: 0.45,
  };
  store.project.clips.push(clip);
  store.selected = { type: 'clip', id: clip.id };
  return clip;
}

export function addPipFromMedia(media) {
  snapshotUndo();
  const pip = {
    id: uid('pip'),
    mediaId: media.id,
    name: media.name,
    start: Number(store.playhead.toFixed(2)),
    inSec: 0,
    duration: Math.min(8, Math.max(1.5, Number(media.duration || 4))),
    x: 0.72,
    y: 0.25,
    scale: 0.36,
    chromaGreen: false,
  };
  store.project.pips.push(pip);
  store.selected = { type: 'pip', id: pip.id };
  return pip;
}

export function addAudioFromMedia(media) {
  snapshotUndo();
  const track = {
    id: uid('aud'),
    mediaId: media.id,
    name: media.name,
    start: Number(store.playhead.toFixed(2)),
    inSec: 0,
    duration: Math.max(0.4, Number(media.duration || 5)),
    volume: 0.85,
    fadeIn: false,
    fadeOut: false,
  };
  store.project.audioTracks.push(track);
  store.selected = { type: 'audio', id: track.id };
  return track;
}

export function addTextLayer(text = 'Tap to Edit', style = 'bold') {
  snapshotUndo();
  const item = {
    id: uid('txt'),
    text,
    start: Number(store.playhead.toFixed(2)),
    end: Number((store.playhead + 3.0).toFixed(2)),
    x: 0.5,
    y: 0.78,
    fontSize: 46,
    fontFamily: 'modern',
    scale: 1,
    opacity: 1,
    animIn: 'pop',
    color: style === 'neon' ? '#00f0ff' : style === 'gold' ? '#ffd60a' : '#ffffff',
    bgColor: style === 'box' ? '#000000' : '',
    strokeColor: '#000000',
    style,
  };
  store.project.textLayers.push(item);
  store.selected = { type: 'text', id: item.id };
  return item;
}

export function addStickerLayer(emoji = '🔥', imageUrl = null, name = '') {
  snapshotUndo();
  const item = {
    id: uid('stk'),
    text: imageUrl ? (name || 'Sticker') : emoji,
    imageUrl: imageUrl || null,
    start: Number(store.playhead.toFixed(2)),
    end: Number((store.playhead + 3.0).toFixed(2)),
    x: 0.5,
    y: 0.35,
    fontSize: 78,
    scale: 1,
  };
  store.project.stickers.push(item);
  store.selected = { type: 'sticker', id: item.id };
  return item;
}

export function splitSelectedOrActiveClip() {
  const ranges = getV1Ranges();
  const t = store.playhead;
  const hit =
    (store.selected?.type === 'clip' && ranges.find((r) => r.clip.id === store.selected.id && t > r.start + 0.15 && t < r.end - 0.15)) ||
    ranges.find((r) => t > r.start + 0.15 && t < r.end - 0.15);
  if (!hit) return false;

  snapshotUndo();
  const c = hit.clip;
  const spd = Math.max(0.25, Number(c.speed || 1));
  const leftEff = t - hit.start;
  const leftSrc = leftEff * spd;
  const rightSrc = Math.max(0.25, c.duration - leftSrc);

  c.duration = Number(leftSrc.toFixed(2));
  const rightClip = {
    ...JSON.parse(JSON.stringify(c)),
    id: uid('clip'),
    inSec: Number((c.inSec + leftSrc).toFixed(2)),
    duration: Number(rightSrc.toFixed(2)),
    transition: 'cut',
  };
  store.project.clips.splice(hit.index + 1, 0, rightClip);
  store.selected = { type: 'clip', id: rightClip.id };
  return true;
}

export function moveClipOrder(clipId, delta) {
  const clips = store.project.clips;
  const idx = clips.findIndex((c) => c.id === clipId);
  const next = idx + delta;
  if (idx < 0 || next < 0 || next >= clips.length) return false;
  snapshotUndo();
  const [item] = clips.splice(idx, 1);
  clips.splice(next, 0, item);
  return true;
}

export function toggleKeyframeAtPlayhead(clip, values = { scale: 1.18, x: 0, y: 0 }) {
  const ranges = getV1Ranges();
  const hit = ranges.find((r) => r.clip.id === clip.id);
  if (!hit) return false;
  snapshotUndo();
  const localT = Math.max(0, Math.min(hit.dur, store.playhead - hit.start));
  clip.keyframes = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  const existingIdx = clip.keyframes.findIndex((k) => Math.abs(k.t - localT) < 0.2);
  if (existingIdx >= 0) {
    clip.keyframes.splice(existingIdx, 1);
    return 'removed';
  }
  clip.keyframes.push({ t: Number(localT.toFixed(2)), ...values });
  clip.keyframes.sort((a, b) => a.t - b.t);
  return 'added';
}

export function generateBeatMarkersForAudio(track, media) {
  snapshotUndo();
  const bpm = Number(media?.bpm || 120);
  const step = 60 / Math.max(60, Math.min(180, bpm));
  const dur = Number(track.duration || media?.duration || 8);
  const beats = [];
  for (let b = step; b < dur - 0.1; b += step) {
    beats.push(Number(b.toFixed(2)));
  }
  track.beats = beats;
  return beats;
}

export function syncClipsToAudioBeats(track) {
  const beats = Array.isArray(track?.beats) ? track.beats : [];
  if (!beats.length || !store.project.clips.length) return false;
  snapshotUndo();
  const step = beats.length > 1 ? Math.max(0.5, beats[1] - beats[0]) : 1.0;
  store.project.clips.forEach((c) => {
    c.duration = Number(Math.min(Math.max(0.5, c.duration), step * 2).toFixed(2));
  });
  return true;
}
