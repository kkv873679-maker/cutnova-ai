import { apiJson, isServerOnline, resolveAssetUrl, uploadMediaFile } from './api.js';
import { svgIcon } from './icons.js';
import {
  FILTER_CSS,
  addAudioFromMedia,
  addMediaItem,
  addPipFromMedia,
  addStickerLayer,
  addTextLayer,
  findSelectedItem,
  generateBeatMarkersForAudio,
  moveClipOrder,
  snapshotUndo,
  splitSelectedOrActiveClip,
  store,
  syncClipsToAudioBeats,
  toggleKeyframeAtPlayhead,
  uid,
} from './state.js';

const EMOJI_STICKERS = ['🔥', '😂', '⚡', '❤️', '🚀', '💯', '🎬', '✨', '😱', '👑', '🎉', '📌', '💥', '💸', '🏆', '🎵'];

const FILTERS = [
  { id: 'none', label: 'Original', cat: 'All' },
  { id: 'vivid', label: 'Vivid', cat: 'Color' },
  { id: 'warm', label: 'Golden', cat: 'Color' },
  { id: 'cool', label: 'Arctic', cat: 'Film' },
  { id: 'cinema', label: 'TealGold', cat: 'Film' },
  { id: 'neon', label: 'Cyber', cat: 'Color' },
  { id: 'vhs', label: 'Retro', cat: 'Retro' },
  { id: 'bw', label: 'Noir B&W', cat: 'Mono' },
];

const TRANSITIONS = [
  { id: 'cut', label: 'None', bg: 'linear-gradient(90deg,#303647 50%,#1b202b 50%)' },
  { id: 'fade', label: 'Mix Fade', bg: 'linear-gradient(90deg,#00e5ff,#1b202b)' },
  { id: 'dissolve', label: 'Dissolve', bg: 'radial-gradient(circle,#fff,#222)' },
  { id: 'wipeleft', label: 'Wipe L', bg: 'linear-gradient(90deg,#00e5ff 55%,#121215 55%)' },
  { id: 'wiperight', label: 'Wipe R', bg: 'linear-gradient(270deg,#fe2c55 55%,#121215 55%)' },
  { id: 'slideup', label: 'Slide Up', bg: 'linear-gradient(0deg,#00e5ff 50%,#121215 50%)' },
  { id: 'zoomin', label: 'Zoom Pull', bg: 'radial-gradient(circle,#00e5ff 18%,#1a1f2b 70%)' },
];

const ANIMATIONS = [
  { id: 'none', label: 'None', bg: '#202430' },
  { id: 'zoom_in', label: 'Zoom In', bg: 'radial-gradient(circle,#00e5ff44,#161b26)' },
  { id: 'zoom_out', label: 'Zoom Out', bg: 'radial-gradient(circle,#fe2c5544,#161b26)' },
  { id: 'ken_burns', label: 'Pan Drift', bg: 'linear-gradient(135deg,#00e5ff33,#a267ff33)' },
  { id: 'shake', label: 'Cam Shake', bg: 'linear-gradient(45deg,#fe2c5544,#ffaa2b33)' },
  { id: 'pop_in', label: 'Pop Elastic', bg: 'radial-gradient(circle,#22d37a44,#161b26)' },
  { id: 'pulse', label: 'Beat Pulse', bg: 'radial-gradient(circle,#00e5ff66,#000)' },
];

const VFX_LIST = [
  { id: 'none', label: 'Clear', grad: '#1c202a' },
  { id: 'letterbox', label: 'Cinema 2.39', grad: 'linear-gradient(180deg,#000 18%,#3a445e 18%,#3a445e 82%,#000 82%)' },
  { id: 'vhs', label: 'Retro VHS', grad: 'linear-gradient(135deg,#2a0845,#fe2c55)' },
  { id: 'sparks', label: 'Ember Sparks', grad: 'radial-gradient(circle,#ffaa2b,#1b130a)' },
  { id: 'glitch', label: 'RGB Split', grad: 'linear-gradient(90deg,#00e5ff33,#fe2c5555,#00e5ff33)' },
  { id: 'pulse', label: 'Club Glow', grad: 'radial-gradient(circle,#00e5ff88,#0d0f18)' },
];

const COLOR_SWATCHES = ['#ffffff', '#000000', '#00e5ff', '#fe2c55', '#ffd60a', '#22d37a', '#a267ff', '#ff6b35'];

const TEXT_STYLES = [
  { id: 'bold', label: 'Outline' },
  { id: 'box', label: 'Pill BG' },
  { id: 'neon', label: 'Cyber' },
  { id: 'karaoke', label: 'Red Alert' },
  { id: 'gold', label: 'Lux Gold' },
];

const FONTS = [
  { id: 'modern', label: 'Modern', css: 'CutNovaModern, sans-serif' },
  { id: 'serif', label: 'Classic', css: 'CutNovaSerif, serif' },
  { id: 'script', label: 'Handwrite', css: 'CutNovaScript, cursive' },
  { id: 'mono', label: 'Typewriter', css: 'CutNovaMono, monospace' },
  { id: 'comic', label: 'Cartoon', css: 'CutNovaComic, sans-serif' },
  { id: 'hindi', label: 'हिन्दी', css: 'CutNovaHindi, sans-serif' },
];

let micRecorder = null;
let micChunks = [];
let activeSubTab = 'style';
let activeStickerTab = 'graphics';
let activeAdjustField = 'brightness';
let activeSpeedTab = 'normal';

export function renderCapCutControls({
  toolbarEl,
  paramSheet,
  paramTitle,
  paramBody,
  refresh,
  showToast,
  openAiModal,
  openMediaModal,
  compositor,
}) {
  const menu = store.menuLevel || 'root';
  const param = store.activeParam || '';
  const sel = findSelectedItem();
  const selType = store.selected?.type;

  toolbarEl.innerHTML = '';
  const addBtn = (iconName, label, opts = {}) => {
    const b = document.createElement('button');
    b.className = `cc-tool-btn${opts.cls ? ' ' + opts.cls : ''}`;
    b.innerHTML = `<span class="ico">${svgIcon(iconName, 19)}</span><span>${label}</span>`;
    b.addEventListener('click', opts.onClick);
    toolbarEl.appendChild(b);
  };

  if (menu === 'root') {
    addBtn('edit', 'Edit', {
      onClick: () => {
        if (!store.selected && store.project.clips.length) store.selected = { type: 'clip', id: store.project.clips[0].id };
        store.menuLevel = 'edit';
        store.activeParam = '';
        refresh();
      },
    });
    addBtn('audio', 'Audio', { onClick: () => { store.menuLevel = 'audio'; store.activeParam = ''; refresh(); } });
    addBtn('text', 'Text', { onClick: () => { store.menuLevel = 'text'; store.activeParam = ''; refresh(); } });
    addBtn('stickers', 'Stickers', { cls: param === 'stickers' ? 'active' : '', onClick: () => { store.activeParam = param === 'stickers' ? '' : 'stickers'; refresh(); } });
    addBtn('overlay', 'Overlay', { onClick: () => { store.menuLevel = 'pip'; store.activeParam = ''; refresh(); } });
    addBtn('effects', 'Effects', { cls: param === 'vfx' ? 'active' : '', onClick: () => { store.activeParam = param === 'vfx' ? '' : 'vfx'; refresh(); } });
    addBtn('filters', 'Filters', {
      cls: param === 'filters' ? 'active' : '',
      onClick: () => {
        if (!store.selected && store.project.clips.length) store.selected = { type: 'clip', id: store.project.clips[0].id };
        store.activeParam = param === 'filters' ? '' : 'filters';
        refresh();
      },
    });
    addBtn('adjust', 'Adjust', {
      cls: param === 'adjust' ? 'active' : '',
      onClick: () => {
        if (!store.selected && store.project.clips.length) store.selected = { type: 'clip', id: store.project.clips[0].id };
        store.activeParam = param === 'adjust' ? '' : 'adjust';
        refresh();
      },
    });
    addBtn('ratio', 'Ratio', { cls: param === 'ratio' ? 'active' : '', onClick: () => { store.activeParam = param === 'ratio' ? '' : 'ratio'; refresh(); } });
    addBtn('ai', 'AI Tools', { cls: 'ai-glow', onClick: () => { store.menuLevel = 'ai'; store.activeParam = ''; refresh(); } });
  } else if (menu === 'edit') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    addBtn('back', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('split', 'Split', { onClick: () => { if (!splitSelectedOrActiveClip()) showToast('Place playhead inside clip'); refresh(); } });
    addBtn('speed', 'Speed', { cls: param === 'speed' ? 'active' : '', onClick: () => { store.activeParam = param === 'speed' ? '' : 'speed'; refresh(); } });
    addBtn('anim', 'Animation', { cls: param === 'anim' ? 'active' : '', onClick: () => { store.activeParam = param === 'anim' ? '' : 'anim'; refresh(); } });
    addBtn('volume', 'Volume', { cls: param === 'volume' ? 'active' : '', onClick: () => { store.activeParam = param === 'volume' ? '' : 'volume'; refresh(); } });
    addBtn('ai', 'AI Restyle', { cls: 'ai-glow', onClick: () => clip && openAiModal('video', { editMediaId: clip.mediaId }) });
    addBtn('filters', 'Filters', { cls: param === 'filters' ? 'active' : '', onClick: () => { store.activeParam = param === 'filters' ? '' : 'filters'; refresh(); } });
    addBtn('adjust', 'Adjust', { cls: param === 'adjust' ? 'active' : '', onClick: () => { store.activeParam = param === 'adjust' ? '' : 'adjust'; refresh(); } });
    addBtn('keyframe', 'Keyframe', {
      onClick: () => {
        if (!clip) return;
        const m = toggleKeyframeAtPlayhead(clip, { scale: 1.22, x: 0, y: 0 });
        showToast(m === 'added' ? 'Keyframe ◆ added' : 'Keyframe removed');
        refresh();
      },
    });
    addBtn('freeze', 'Freeze', {
      onClick: async () => {
        if (!clip || !compositor) return;
        const file = await compositor.captureFrameFile();
        const media = await uploadMediaFile(file, 'freeze');
        addMediaItem(media);
        snapshotUndo();
        const idx = store.project.clips.findIndex((c) => c.id === clip.id);
        const fClip = { id: uid('clip'), mediaId: media.id, name: 'Freeze', inSec: 0, duration: 2.5, speed: 1, volume: 0, muted: true, filter: clip.filter || 'none', animation: 'zoom_in', transition: 'cut' };
        store.project.clips.splice(idx + 1, 0, fClip);
        store.selected = { type: 'clip', id: fClip.id };
        showToast('Freeze Frame added (2.5s)');
        refresh();
      },
    });
    addBtn('flip', 'Flip', { onClick: () => { if (clip) { snapshotUndo(); clip.flipH = !clip.flipH; refresh(); } } });
    addBtn('rotate', 'Rotate', { onClick: () => { if (clip) { snapshotUndo(); clip.rotate = ((clip.rotate || 0) + 90) % 360; refresh(); } } });
    addBtn('reverse', 'Reverse', { cls: clip?.reverse ? 'active' : '', onClick: () => { if (clip) { snapshotUndo(); clip.reverse = !clip.reverse; refresh(); } } });
    addBtn('duplicate', 'Duplicate', {
      onClick: () => {
        if (!clip) return;
        snapshotUndo();
        const idx = store.project.clips.findIndex((c) => c.id === clip.id);
        const copy = { ...JSON.parse(JSON.stringify(clip)), id: uid('clip') };
        store.project.clips.splice(idx + 1, 0, copy);
        store.selected = { type: 'clip', id: copy.id };
        refresh();
      },
    });
    addBtn('left', 'Move L', { onClick: () => { if (clip && moveClipOrder(clip.id, -1)) refresh(); } });
    addBtn('right', 'Move R', { onClick: () => { if (clip && moveClipOrder(clip.id, 1)) refresh(); } });
    addBtn('delete', 'Delete', {
      cls: 'danger',
      onClick: () => {
        if (!clip) return;
        snapshotUndo();
        store.project.clips = store.project.clips.filter((c) => c.id !== clip.id);
        store.selected = null;
        store.menuLevel = 'root';
        store.activeParam = '';
        refresh();
      },
    });
  } else if (menu === 'audio') {
    const isRec = micRecorder && micRecorder.state === 'recording';
    addBtn('back', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('audio', 'Sounds', { onClick: () => openMediaModal('audio') });
    addBtn('effects', 'Sound FX', { onClick: () => openMediaModal('sfx') });
    addBtn('ai', 'AI Voice', { cls: 'ai-glow', onClick: () => openAiModal('tts') });
    addBtn('mic', isRec ? 'Stop' : 'Record', { cls: isRec ? 'danger' : '', onClick: () => toggleMicRecord(refresh, showToast) });
    if (selType === 'audio' && sel) {
      addBtn('beats', 'Beats', { cls: 'ai-glow', onClick: () => { const b = generateBeatMarkersForAudio(sel, store.mediaMap.get(sel.mediaId)); showToast(`Added ${b.length} beats`); refresh(); } });
      addBtn('split', 'Beat Cut', { onClick: () => { if (!sel.beats?.length) generateBeatMarkersForAudio(sel, store.mediaMap.get(sel.mediaId)); if (syncClipsToAudioBeats(sel)) showToast('Synced cuts to beat!'); refresh(); } });
      addBtn('volume', 'Volume', { cls: param === 'aud_vol' ? 'active' : '', onClick: () => { store.activeParam = param === 'aud_vol' ? '' : 'aud_vol'; refresh(); } });
      addBtn('anim', 'Fade', { cls: param === 'aud_fade' ? 'active' : '', onClick: () => { store.activeParam = param === 'aud_fade' ? '' : 'aud_fade'; refresh(); } });
      addBtn('delete', 'Delete', {
        cls: 'danger',
        onClick: () => {
          snapshotUndo();
          store.project.audioTracks = store.project.audioTracks.filter((x) => x.id !== sel.id);
          store.selected = null;
          store.activeParam = '';
          refresh();
        },
      });
    }
  } else if (menu === 'text') {
    addBtn('back', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('text', 'Add text', { onClick: () => { addTextLayer('Tap to Edit', 'box'); store.activeParam = 'text_edit'; refresh(); } });
    addBtn('captions', 'Auto captions', { cls: 'ai-glow', onClick: () => runAutoCaptions(refresh, showToast) });
    addBtn('stickers', 'Stickers', { cls: param === 'stickers' ? 'active' : '', onClick: () => { store.activeParam = param === 'stickers' ? '' : 'stickers'; refresh(); } });
    if ((selType === 'text' || selType === 'sticker') && sel) {
      addBtn('edit', 'Style & Font', { cls: param === 'text_edit' ? 'active' : '', onClick: () => { store.activeParam = param === 'text_edit' ? '' : 'text_edit'; refresh(); } });
      addBtn('delete', 'Delete', {
        cls: 'danger',
        onClick: () => {
          snapshotUndo();
          store.project.textLayers = store.project.textLayers.filter((x) => x.id !== sel.id);
          store.project.stickers = store.project.stickers.filter((x) => x.id !== sel.id);
          store.selected = null;
          store.activeParam = '';
          refresh();
        },
      });
    }
  } else if (menu === 'ai') {
    addBtn('back', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('templates', 'Script Video', { cls: 'ai-glow', onClick: () => openAiModal('director') });
    addBtn('ai', 'AI Video', { cls: 'ai-glow', onClick: () => openAiModal('video') });
    addBtn('captions', 'Auto Captions', { onClick: () => runAutoCaptions(refresh, showToast) });
    addBtn('mic', 'AI Voice', { onClick: () => openAiModal('tts') });
    addBtn('canvas', 'AI Image', { onClick: () => openAiModal('image') });
  } else if (menu === 'pip') {
    addBtn('back', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('overlay', 'Add overlay', { onClick: () => openMediaModal('pip') });
    addBtn('effects', 'FX Overlays', { onClick: () => openMediaModal('overlay_fx') });
    if (selType === 'pip' && sel) {
      addBtn('chroma', 'Cutout', { cls: param === 'pip_chroma' ? 'active' : '', onClick: () => { store.activeParam = param === 'pip_chroma' ? '' : 'pip_chroma'; refresh(); } });
      addBtn('mask', 'Mask', { cls: param === 'pip_mask' ? 'active' : '', onClick: () => { store.activeParam = param === 'pip_mask' ? '' : 'pip_mask'; refresh(); } });
      addBtn('adjust', 'Opacity', { cls: param === 'pip_size' ? 'active' : '', onClick: () => { store.activeParam = param === 'pip_size' ? '' : 'pip_size'; refresh(); } });
      addBtn('delete', 'Delete', {
        cls: 'danger',
        onClick: () => {
          snapshotUndo();
          store.project.pips = store.project.pips.filter((x) => x.id !== sel.id);
          store.selected = null;
          store.activeParam = '';
          refresh();
        },
      });
    }
  }

  // ==================== VISUAL CAPCUT PARAMETER SHEETS ====================
  if (!param) {
    paramSheet.classList.add('hidden');
    return;
  }

  const showSheet = (title, builder) => {
    paramTitle.textContent = title;
    paramBody.innerHTML = '';
    paramSheet.classList.remove('hidden');
    builder(paramBody);
  };

  if (param === 'filters') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    const previewMedia = store.mediaMap.get(clip.mediaId) || store.mediaLibrary.find((m) => m.thumbUrl);
    return showSheet('Filters', (root) => {
      const strip = document.createElement('div');
      strip.className = 'visual-strip';
      FILTERS.forEach((f) => {
        const card = document.createElement('button');
        card.className = `visual-card${(clip.filter || 'none') === f.id ? ' active' : ''}`;
        const box = document.createElement('div');
        box.className = 'visual-card-box';
        box.style.filter = FILTER_CSS[f.id] || 'none';
        if (previewMedia?.thumbUrl) {
          box.style.backgroundImage = `url("${resolveAssetUrl(previewMedia.thumbUrl)}")`;
        } else {
          box.style.background = 'linear-gradient(135deg,#00e5ff,#fe2c55)';
        }
        const lbl = document.createElement('span');
        lbl.textContent = f.label;
        card.append(box, lbl);
        card.onclick = () => { snapshotUndo(); clip.filter = f.id; refresh(); };
        strip.appendChild(card);
      });
      const applyAll = chip('Apply to all clips', false, () => {
        snapshotUndo();
        store.project.clips.forEach((c) => { c.filter = clip.filter; });
        showToast(`Applied ${clip.filter} to all clips`);
      });
      root.append(strip, applyAll);
    });
  }

  if (param === 'vfx') {
    return showSheet('Video Effects', (root) => {
      const strip = document.createElement('div');
      strip.className = 'visual-strip';
      VFX_LIST.forEach((v) => {
        const card = document.createElement('button');
        card.className = `visual-card${(store.project.vfx || 'none') === v.id ? ' active' : ''}`;
        const box = document.createElement('div');
        box.className = 'visual-card-box';
        box.style.background = v.grad;
        const lbl = document.createElement('span');
        lbl.textContent = v.label;
        card.append(box, lbl);
        card.onclick = () => { snapshotUndo(); store.project.vfx = v.id; refresh(); };
        strip.appendChild(card);
      });
      root.appendChild(strip);
    });
  }

  if (param === 'transition' && selType === 'clip' && sel) {
    return showSheet('Transitions', (root) => {
      const strip = document.createElement('div');
      strip.className = 'visual-strip';
      TRANSITIONS.forEach((tr) => {
        const card = document.createElement('button');
        card.className = `visual-card${(sel.transition || 'cut') === tr.id ? ' active' : ''}`;
        const box = document.createElement('div');
        box.className = 'visual-card-box';
        box.style.background = tr.bg;
        const lbl = document.createElement('span');
        lbl.textContent = tr.label;
        card.append(box, lbl);
        card.onclick = () => { snapshotUndo(); sel.transition = tr.id; refresh(); };
        strip.appendChild(card);
      });
      root.append(strip, sliderRow('Duration (s)', sel.transDur ?? 0.45, 0.15, 1.2, 0.05, (v) => { sel.transDur = v; refresh(false); }));
    });
  }

  if (param === 'anim') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('In / Combo Animation', (root) => {
      const strip = document.createElement('div');
      strip.className = 'visual-strip';
      ANIMATIONS.forEach((a) => {
        const card = document.createElement('button');
        card.className = `visual-card${(clip.animation || 'none') === a.id ? ' active' : ''}`;
        const box = document.createElement('div');
        box.className = 'visual-card-box';
        box.style.background = a.bg;
        box.innerHTML = svgIcon('anim', 20);
        const lbl = document.createElement('span');
        lbl.textContent = a.label;
        card.append(box, lbl);
        card.onclick = () => { snapshotUndo(); clip.animation = a.id; refresh(); };
        strip.appendChild(card);
      });
      root.appendChild(strip);
    });
  }

  if (param === 'adjust') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Adjust', (root) => {
      const cfg = {
        brightness: { label: 'Brightness', min: -0.4, max: 0.4, step: 0.05, def: 0 },
        contrast: { label: 'Contrast', min: 0.6, max: 1.7, step: 0.05, def: 1 },
        saturation: { label: 'Saturation', min: 0, max: 1.9, step: 0.05, def: 1 },
      }[activeAdjustField];
      root.appendChild(
        sliderRow(cfg.label, clip[activeAdjustField] ?? cfg.def, cfg.min, cfg.max, cfg.step, (v) => {
          clip[activeAdjustField] = v;
          refresh(false);
        })
      );
      const row = document.createElement('div');
      row.className = 'chip-row';
      [
        { k: 'brightness', l: '☀️ Brightness' },
        { k: 'contrast', l: '◐ Contrast' },
        { k: 'saturation', l: '🎨 Saturation' },
      ].forEach((f) => {
        row.appendChild(chip(f.l, activeAdjustField === f.k, () => { activeAdjustField = f.k; refresh(); }));
      });
      root.appendChild(row);
    });
  }

  if (param === 'speed') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Speed', (root) => {
      const tabs = makeTabStrip([
        { id: 'normal', label: 'Normal' },
        { id: 'curve', label: 'Curve' },
      ], activeSpeedTab, (id) => { activeSpeedTab = id; refresh(); });
      root.appendChild(tabs);

      if (activeSpeedTab === 'normal') {
        root.appendChild(sliderRow('Speed', clip.speed ?? 1, 0.25, 3, 0.25, (v) => { clip.speed = v; refresh(true); }));
        const row = document.createElement('div');
        row.className = 'chip-row';
        [0.5, 1, 1.5, 2, 3].forEach((sp) => {
          row.appendChild(chip(`${sp}x`, Number(clip.speed || 1) === sp, () => { snapshotUndo(); clip.speed = sp; refresh(); }));
        });
        root.appendChild(row);
      } else {
        const strip = document.createElement('div');
        strip.className = 'visual-strip';
        [
          { l: 'Montage', s: 1.5 },
          { l: 'Hero Time', s: 0.5 },
          { l: 'Bullet', s: 2.0 },
          { l: 'Flash Cut', s: 2.5 },
        ].forEach((cv) => {
          const card = document.createElement('button');
          card.className = `visual-card${Number(clip.speed || 1) === cv.s ? ' active' : ''}`;
          const box = document.createElement('div');
          box.className = 'visual-card-box';
          box.innerHTML = svgIcon('curve', 24);
          const lbl = document.createElement('span');
          lbl.textContent = cv.l;
          card.append(box, lbl);
          card.onclick = () => { snapshotUndo(); clip.speed = cv.s; refresh(); };
          strip.appendChild(card);
        });
        root.appendChild(strip);
      }
    });
  }

  if (param === 'stickers') {
    return showSheet('Stickers', (root) => {
      root.appendChild(
        makeTabStrip(
          [
            { id: 'graphics', label: 'Pro Graphics' },
            { id: 'emoji', label: 'Emoji' },
          ],
          activeStickerTab,
          (id) => { activeStickerTab = id; refresh(); }
        )
      );
      if (activeStickerTab === 'graphics' && store.stickerLibrary.length) {
        const grid = document.createElement('div');
        grid.className = 'sticker-grid';
        store.stickerLibrary.forEach((st) => {
          const card = document.createElement('button');
          card.className = 'sticker-img-card';
          card.innerHTML = `<img src="${resolveAssetUrl(st.url)}" alt="${st.name}" />`;
          card.onclick = () => { addStickerLayer(st.name, st.url, st.name); refresh(); };
          grid.appendChild(card);
        });
        root.appendChild(grid);
      } else {
        const row = document.createElement('div');
        row.className = 'chip-row';
        EMOJI_STICKERS.forEach((em) => {
          const b = chip(em, false, () => { addStickerLayer(em); refresh(); });
          b.style.fontSize = '20px';
          row.appendChild(b);
        });
        root.appendChild(row);
      }
    });
  }

  if (param === 'text_edit' && (selType === 'text' || selType === 'sticker') && sel) {
    return showSheet(selType === 'sticker' ? 'Sticker Transform' : 'Text Studio', (root) => {
      if (selType === 'sticker') {
        root.appendChild(sliderRow('Scale', sel.scale ?? 1, 0.4, 2.4, 0.1, (v) => { sel.scale = v; refresh(false); }));
        return;
      }

      const inpRow = document.createElement('div');
      inpRow.className = 'ctrl-row';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = sel.text || '';
      inp.placeholder = 'Enter caption text...';
      inp.addEventListener('input', () => { sel.text = inp.value; refresh(false); });
      inpRow.appendChild(inp);
      root.appendChild(inpRow);

      root.appendChild(
        makeTabStrip(
          [
            { id: 'style', label: 'Style' },
            { id: 'font', label: 'Fonts' },
            { id: 'anim', label: 'Animation' },
          ],
          activeSubTab,
          (id) => { activeSubTab = id; refresh(); }
        )
      );

      if (activeSubTab === 'style') {
        const dots = document.createElement('div');
        dots.className = 'color-dots';
        COLOR_SWATCHES.forEach((hex) => {
          const dot = document.createElement('button');
          dot.className = `color-dot${sel.color === hex ? ' active' : ''}`;
          dot.style.background = hex;
          dot.onclick = () => { snapshotUndo(); sel.color = hex; refresh(); };
          dots.appendChild(dot);
        });
        const pRow = document.createElement('div');
        pRow.className = 'chip-row';
        TEXT_STYLES.forEach((st) => {
          pRow.appendChild(chip(st.label, sel.style === st.id, () => {
            snapshotUndo();
            sel.style = st.id;
            sel.bgColor = st.id === 'box' ? '#000000' : '';
            refresh();
          }));
        });
        root.append(dots, pRow, sliderRow('Size', sel.scale ?? 1, 0.5, 2.4, 0.1, (v) => { sel.scale = v; refresh(false); }));
      } else if (activeSubTab === 'font') {
        const fStrip = document.createElement('div');
        fStrip.className = 'visual-strip';
        FONTS.forEach((f) => {
          const btn = document.createElement('button');
          btn.className = `font-pill-card${(sel.fontFamily || 'modern') === f.id ? ' active' : ''}`;
          btn.style.fontFamily = f.css;
          btn.textContent = f.label;
          btn.onclick = () => { snapshotUndo(); sel.fontFamily = f.id; refresh(); };
          fStrip.appendChild(btn);
        });
        root.appendChild(fStrip);
      } else {
        const aRow = document.createElement('div');
        aRow.className = 'chip-row';
        ['none', 'pop', 'typewriter', 'slide_up', 'fade'].forEach((am) => {
          aRow.appendChild(chip(am.toUpperCase(), (sel.animIn || 'pop') === am, () => { snapshotUndo(); sel.animIn = am; refresh(); }));
        });
        root.appendChild(aRow);
      }
    });
  }

  if (param === 'ratio') {
    return showSheet('Aspect Ratio & Canvas', (root) => {
      const rRow = document.createElement('div');
      rRow.className = 'chip-row';
      ['9:16', '16:9', '1:1', '4:5'].forEach((ar) => {
        rRow.appendChild(chip(ar, store.project.aspectRatio === ar, () => { snapshotUndo(); store.project.aspectRatio = ar; refresh(); }));
      });
      const bRow = document.createElement('div');
      bRow.className = 'chip-row';
      [
        { id: 'fit', label: 'Fit' },
        { id: 'fill', label: 'Crop Fill' },
        { id: 'blur', label: 'Blur Canvas' },
      ].forEach((m) => {
        bRow.appendChild(chip(m.label, store.project.bgMode === m.id, () => { snapshotUndo(); store.project.bgMode = m.id; refresh(); }));
      });
      root.append(rRow, bRow);
    });
  }

  if (param === 'volume') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Clip Volume', (root) => {
      root.appendChild(sliderRow('Volume', clip.volume ?? 1, 0, 2, 0.05, (v) => { clip.volume = v; refresh(false); }));
    });
  }

  if (param === 'aud_vol' && selType === 'audio' && sel) {
    return showSheet('Audio Volume', (root) => {
      root.appendChild(sliderRow('Volume', sel.volume ?? 0.85, 0, 2, 0.05, (v) => { sel.volume = v; refresh(false); }));
    });
  }

  if (param === 'aud_fade' && selType === 'audio' && sel) {
    return showSheet('Audio Fade', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      row.appendChild(chip('Fade In', Boolean(sel.fadeIn), () => { snapshotUndo(); sel.fadeIn = !sel.fadeIn; refresh(); }));
      row.appendChild(chip('Fade Out', Boolean(sel.fadeOut), () => { snapshotUndo(); sel.fadeOut = !sel.fadeOut; refresh(); }));
      root.appendChild(row);
    });
  }

  if (param === 'pip_chroma' && selType === 'pip' && sel) {
    return showSheet('Cutout & Blend', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      row.appendChild(chip('Green Screen', Boolean(sel.chromaGreen), () => { snapshotUndo(); sel.chromaGreen = !sel.chromaGreen; refresh(); }));
      row.appendChild(chip('Screen Blend (Black BG)', sel.blend === 'screen', () => { snapshotUndo(); sel.blend = sel.blend === 'screen' ? 'normal' : 'screen'; refresh(); }));
      root.appendChild(row);
    });
  }

  if (param === 'pip_mask' && selType === 'pip' && sel) {
    return showSheet('Mask Shape', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      ['none', 'circle', 'rounded'].forEach((mk) => {
        row.appendChild(chip(mk.toUpperCase(), (sel.mask || 'none') === mk, () => { snapshotUndo(); sel.mask = mk; refresh(); }));
      });
      root.appendChild(row);
    });
  }

  if (param === 'pip_size' && selType === 'pip' && sel) {
    return showSheet('Overlay Size & Opacity', (root) => {
      root.append(
        sliderRow('Scale', sel.scale ?? 0.36, 0.15, 0.9, 0.05, (v) => { sel.scale = v; refresh(false); }),
        sliderRow('Opacity', sel.opacity ?? 1, 0.1, 1, 0.05, (v) => { sel.opacity = v; refresh(false); })
      );
    });
  }

  paramSheet.classList.add('hidden');
}

function makeTabStrip(tabs, activeId, onPick) {
  const wrap = document.createElement('div');
  wrap.className = 'tab-strip';
  tabs.forEach((t) => {
    const b = document.createElement('button');
    b.className = `tab-link${activeId === t.id ? ' active' : ''}`;
    b.textContent = t.label;
    b.onclick = () => onPick(t.id);
    wrap.appendChild(b);
  });
  return wrap;
}

function chip(text, active, onClick) {
  const b = document.createElement('button');
  b.className = `chip-btn${active ? ' active' : ''}`;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function sliderRow(name, val, min, max, step, onInput) {
  const row = document.createElement('div');
  row.className = 'ctrl-row';
  const lbl = document.createElement('label');
  lbl.textContent = `${name} (${Number(val).toFixed(2)})`;
  const inp = document.createElement('input');
  inp.type = 'range';
  inp.min = min;
  inp.max = max;
  inp.step = step;
  inp.value = val;
  inp.addEventListener('input', () => {
    const num = Number(inp.value);
    lbl.textContent = `${name} (${num.toFixed(2)})`;
    onInput(num);
  });
  row.append(lbl, inp);
  return row;
}

async function toggleMicRecord(refresh, showToast) {
  if (micRecorder && micRecorder.state === 'recording') {
    micRecorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    micChunks = [];
    micRecorder = new MediaRecorder(stream);
    micRecorder.ondataavailable = (e) => { if (e.data.size > 0) micChunks.push(e.data); };
    micRecorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(micChunks, { type: micRecorder.mimeType || 'audio/webm' });
      const file = new File([blob], `Mic_${Date.now().toString(36)}.webm`, { type: blob.type });
      const media = await uploadMediaFile(file, 'mic');
      addMediaItem(media);
      addAudioFromMedia(media);
      showToast('Voiceover recorded onto Audio track!');
      refresh();
    };
    micRecorder.start();
    showToast('Recording Mic… Tap Stop when done');
    refresh();
  } catch (err) {
    showToast(`Mic error: ${err.message}`);
  }
}

async function runAutoCaptions(refresh, showToast) {
  const clip = store.selected?.type === 'clip' ? findSelectedItem() : store.project.clips[0];
  if (!isServerOnline() || !clip) {
    const scriptPrompt = window.prompt('Enter script/dialogue to generate CapCut captions:');
    if (!scriptPrompt) return;
    const words = scriptPrompt.trim().split(/\s+/);
    const dur = Math.max(3, clip?.duration || words.length * 0.48);
    const chunks = [];
    for (let i = 0; i < words.length; i += 4) chunks.push(words.slice(i, i + 4).join(' '));
    const step = dur / Math.max(1, chunks.length);
    snapshotUndo();
    chunks.forEach((txt, i) => {
      store.project.textLayers.push({
        id: uid('txt'),
        text: txt,
        start: Number((i * step).toFixed(2)),
        end: Number(((i + 1) * step).toFixed(2)),
        x: 0.5,
        y: 0.78,
        fontSize: 44,
        fontFamily: 'modern',
        scale: 1,
        color: '#ffffff',
        style: 'karaoke',
      });
    });
    showToast(`Added ${chunks.length} styled captions!`);
    refresh();
    return;
  }
  try {
    showToast('Generating AI Auto-Captions…');
    const data = await apiJson('/api/ai/captions', {
      method: 'POST',
      body: JSON.stringify({ mediaId: clip?.mediaId, duration: clip?.duration || 8 }),
    });
    if (Array.isArray(data.captions) && data.captions.length) {
      snapshotUndo();
      for (const c of data.captions) {
        store.project.textLayers.push({
          id: uid('txt'),
          text: c.text,
          start: Number(c.start || 0),
          end: Number(c.end || 2),
          x: 0.5,
          y: 0.78,
          fontSize: 44,
          fontFamily: 'modern',
          scale: 1,
          color: '#ffffff',
          style: 'karaoke',
        });
      }
      showToast(`Added ${data.captions.length} timed captions!`);
      refresh();
    }
  } catch (err) {
    showToast(err.message);
  }
}
