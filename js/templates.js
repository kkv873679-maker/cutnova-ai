import { snapshotUndo, store, uid } from './state.js';

export const TEMPLATES = [
  {
    id: 'tpl_phonk_beat',
    name: 'Phonk Beat Sync',
    tag: 'Trending 🔥',
    duration: '8.0s',
    clipsNeeded: 4,
    aspectRatio: '9:16',
    gradient: 'linear-gradient(135deg,#0f0c29,#302b63,#fe2c55)',
    audioId: 'pack_phonk',
    fallbackStock: 'stock_neon',
    vfx: 'pulse',
    buildClips: [
      { dur: 1.8, filter: 'neon', anim: 'zoom_in', trans: 'cut', caption: 'WAIT FOR THE DROP ⚡' },
      { dur: 1.6, filter: 'vivid', anim: 'shake', trans: 'zoomin', caption: 'BEAT HIT 🔥' },
      { dur: 2.0, filter: 'cinema', anim: 'zoom_out', trans: 'wipeleft', caption: 'PURE ENERGY 💯' },
      { dur: 2.6, filter: 'neon', anim: 'ken_burns', trans: 'dissolve', caption: 'FOLLOW FOR MORE 🚀' },
    ],
  },
  {
    id: 'tpl_pappu_comedy',
    name: '2D Comedy Skit',
    tag: 'Viral Reel 😂',
    duration: '9.0s',
    clipsNeeded: 3,
    aspectRatio: '9:16',
    gradient: 'linear-gradient(135deg,#197ae0,#ff6b86)',
    audioId: 'pack_comedy',
    fallbackStock: 'stock_comic',
    vfx: 'none',
    buildClips: [
      { dur: 3.0, filter: 'vivid', anim: 'pop_in', trans: 'cut', caption: 'Exam subah 9 baje 😱' },
      { dur: 3.0, filter: 'warm', anim: 'shake', trans: 'slideup', caption: 'Syllabus abhi start 😂' },
      { dur: 3.0, filter: 'vivid', anim: 'zoom_in', trans: 'wipeleft', caption: 'Ab kya hoga bhai 💀' },
    ],
  },
  {
    id: 'tpl_shop_promo',
    name: 'Shop Flash Sale',
    tag: 'Business 🛍️',
    duration: '8.5s',
    clipsNeeded: 3,
    aspectRatio: '9:16',
    gradient: 'linear-gradient(135deg,#0f2027,#203a43,#22d37a)',
    audioId: 'pack_lofi',
    fallbackStock: 'stock_minimal',
    vfx: 'sparks',
    buildClips: [
      { dur: 2.5, filter: 'vivid', anim: 'zoom_in', trans: 'cut', caption: 'MEGA OFFER TODAY 🔥' },
      { dur: 3.0, filter: 'warm', anim: 'ken_burns', trans: 'fade', caption: 'Best Quality • Low Price' },
      { dur: 3.0, filter: 'vivid', anim: 'pop_in', trans: 'zoomin', caption: 'Visit Shop Today! 📍' },
    ],
  },
  {
    id: 'tpl_cinema_vlog',
    name: 'Cinematic Sunset',
    tag: 'Aesthetic ✨',
    duration: '10.0s',
    clipsNeeded: 3,
    aspectRatio: '9:16',
    gradient: 'linear-gradient(135deg,#140f0c,#73441b,#ffb020)',
    audioId: 'pack_cinema',
    fallbackStock: 'stock_gold',
    vfx: 'letterbox',
    buildClips: [
      { dur: 3.5, filter: 'cinema', anim: 'ken_burns', trans: 'cut', caption: 'Moments like this…' },
      { dur: 3.2, filter: 'warm', anim: 'zoom_out', trans: 'dissolve', caption: 'Golden hour memories ✨' },
      { dur: 3.3, filter: 'cinema', anim: 'zoom_in', trans: 'fade', caption: 'Shot on CutNova' },
    ],
  },
  {
    id: 'tpl_retro_vhs',
    name: '90s Retro Tape',
    tag: 'VHS Glitch 📼',
    duration: '7.5s',
    clipsNeeded: 3,
    aspectRatio: '9:16',
    gradient: 'linear-gradient(135deg,#200122,#6f0000,#00e5ff)',
    audioId: 'pack_lofi',
    fallbackStock: 'stock_neon',
    vfx: 'vhs',
    buildClips: [
      { dur: 2.5, filter: 'vhs', anim: 'shake', trans: 'cut', caption: 'PLAY ▸ 1998' },
      { dur: 2.5, filter: 'vhs', anim: 'zoom_in', trans: 'wipeleft', caption: 'THROWBACK VIBES' },
      { dur: 2.5, filter: 'bw', anim: 'zoom_out', trans: 'dissolve', caption: 'MEMORIES REWIND ⏪' },
    ],
  },
];

export function applyTemplateToProject(tpl, userMediaList = []) {
  snapshotUndo();
  const fallbackMedia = store.mediaMap.get(tpl.fallbackStock) || store.mediaLibrary.find((m) => m.kind !== 'audio');
  const picked = userMediaList.length ? userMediaList : fallbackMedia ? [fallbackMedia] : [];
  if (!picked.length) return false;

  store.project = {
    id: uid('proj'),
    title: tpl.name,
    aspectRatio: tpl.aspectRatio,
    resolution: '720p',
    bgMode: 'fill',
    vfx: tpl.vfx || 'none',
    clips: [],
    pips: [],
    textLayers: [],
    stickers: [],
    audioTracks: [],
  };

  let cursor = 0;
  tpl.buildClips.forEach((slot, idx) => {
    const m = picked[idx % picked.length];
    store.project.clips.push({
      id: uid('clip'),
      mediaId: m.id,
      name: `${m.name}`,
      inSec: 0,
      duration: m.kind === 'video' ? Math.min(slot.dur, Math.max(0.5, m.duration || slot.dur)) : slot.dur,
      speed: 1,
      volume: 0,
      muted: true,
      filter: slot.filter,
      animation: slot.anim,
      brightness: 0,
      contrast: 1,
      saturation: 1,
      flipH: false,
      rotate: 0,
      reverse: false,
      transition: slot.trans,
      transDur: 0.45,
      keyframes: [],
    });
    store.project.textLayers.push({
      id: uid('txt'),
      text: slot.caption,
      start: Number(cursor.toFixed(2)),
      end: Number((cursor + slot.dur).toFixed(2)),
      x: 0.5,
      y: 0.78,
      fontSize: 44,
      scale: 1,
      color: '#ffffff',
      bgColor: '',
      style: tpl.vfx === 'vhs' ? 'box' : tpl.vfx === 'pulse' ? 'neon' : 'karaoke',
    });
    cursor += slot.dur;
  });

  const aud = store.mediaMap.get(tpl.audioId);
  if (aud) {
    store.project.audioTracks.push({
      id: uid('aud'),
      mediaId: aud.id,
      name: aud.name,
      start: 0,
      inSec: 0,
      duration: Math.min(cursor, Number(aud.duration || cursor)),
      volume: 0.9,
      fadeIn: true,
      fadeOut: true,
    });
  }

  store.selected = store.project.clips[0] ? { type: 'clip', id: store.project.clips[0].id } : null;
  store.playhead = 0;
  return true;
}
