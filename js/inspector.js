import { apiJson, isServerOnline, uploadMediaFile } from './api.js';
import {
  addAudioFromMedia,
  addMediaItem,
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

const STICKERS = ['🔥', '😂', '⚡', '❤️', '🚀', '💯', '🎬', '✨', '😱', '👑', '🎉', '📌'];
const FILTERS = [
  { id: 'none', label: 'Normal' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Arctic' },
  { id: 'cinema', label: 'TealGold' },
  { id: 'bw', label: 'B&W' },
  { id: 'vhs', label: 'VHS' },
  { id: 'neon', label: 'Neon' },
];
const TRANSITIONS = ['cut', 'fade', 'wipeleft', 'wiperight', 'slideup', 'zoomin', 'dissolve'];
const ANIMATIONS = [
  { id: 'none', label: 'None' },
  { id: 'zoom_in', label: 'Zoom In' },
  { id: 'zoom_out', label: 'Zoom Out' },
  { id: 'ken_burns', label: 'Ken Burns' },
  { id: 'shake', label: 'Shake' },
  { id: 'pop_in', label: 'Pop In' },
  { id: 'pulse', label: 'Beat Pulse' },
];
const VFX_LIST = [
  { id: 'none', label: 'None' },
  { id: 'letterbox', label: 'Cinema Bars' },
  { id: 'vhs', label: 'Retro VHS' },
  { id: 'sparks', label: 'Sparks ✨' },
  { id: 'glitch', label: 'RGB Glitch' },
  { id: 'pulse', label: 'Neon Pulse' },
];

let micRecorder = null;
let micChunks = [];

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

  // 1) Render Single Contextual CapCut Bottom Toolbar
  toolbarEl.innerHTML = '';
  const addBtn = (ico, label, opts = {}) => {
    const b = document.createElement('button');
    b.className = `cc-tool-btn${opts.cls ? ' ' + opts.cls : ''}`;
    b.innerHTML = `<span class="ico">${ico}</span><span>${label}</span>`;
    b.addEventListener('click', opts.onClick);
    toolbarEl.appendChild(b);
  };

  if (menu === 'root') {
    addBtn('✂️', 'Edit', {
      onClick: () => {
        if (!store.selected && store.project.clips.length) {
          store.selected = { type: 'clip', id: store.project.clips[0].id };
        }
        store.menuLevel = 'edit';
        store.activeParam = '';
        refresh();
      },
    });
    addBtn('🎵', 'Audio', {
      onClick: () => {
        store.menuLevel = 'audio';
        store.activeParam = '';
        refresh();
      },
    });
    addBtn('T', 'Text', {
      onClick: () => {
        store.menuLevel = 'text';
        store.activeParam = '';
        refresh();
      },
    });
    addBtn('✨', 'AI Tools', {
      cls: 'ai-glow',
      onClick: () => {
        store.menuLevel = 'ai';
        store.activeParam = '';
        refresh();
      },
    });
    addBtn('🖼️', 'Overlay', {
      onClick: () => {
        store.menuLevel = 'pip';
        store.activeParam = '';
        refresh();
      },
    });
    addBtn('✨', 'Effects', {
      cls: param === 'vfx' ? 'active' : '',
      onClick: () => {
        store.activeParam = store.activeParam === 'vfx' ? '' : 'vfx';
        refresh();
      },
    });
    addBtn('💄', 'Filters', {
      onClick: () => {
        if (!store.selected && store.project.clips.length) {
          store.selected = { type: 'clip', id: store.project.clips[0].id };
        }
        store.activeParam = store.activeParam === 'filters' ? '' : 'filters';
        refresh();
      },
    });
    addBtn('📐', 'Ratio', {
      onClick: () => {
        store.activeParam = store.activeParam === 'ratio' ? '' : 'ratio';
        refresh();
      },
    });
    addBtn('😎', 'Stickers', {
      onClick: () => {
        store.activeParam = store.activeParam === 'stickers' ? '' : 'stickers';
        refresh();
      },
    });
    addBtn('🎛️', 'Adjust', {
      onClick: () => {
        if (!store.selected && store.project.clips.length) {
          store.selected = { type: 'clip', id: store.project.clips[0].id };
        }
        store.activeParam = store.activeParam === 'adjust' ? '' : 'adjust';
        refresh();
      },
    });
  } else if (menu === 'edit') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    addBtn('‹', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('✂️', 'Split', {
      onClick: () => {
        if (!splitSelectedOrActiveClip()) showToast('Move playhead inside a clip to split');
        refresh();
      },
    });
    addBtn('⚡', 'Speed', { cls: param === 'speed' ? 'active' : '', onClick: () => { store.activeParam = param === 'speed' ? '' : 'speed'; refresh(); } });
    addBtn('🪄', 'Animation', { cls: param === 'anim' ? 'active' : '', onClick: () => { store.activeParam = param === 'anim' ? '' : 'anim'; refresh(); } });
    addBtn('◆', 'Keyframe', {
      onClick: () => {
        if (!clip) return;
        const mode = toggleKeyframeAtPlayhead(clip, { scale: 1.2, x: 0, y: 0 });
        showToast(mode === 'added' ? 'Keyframe ◆ added at playhead' : 'Keyframe removed');
        refresh();
      },
    });
    addBtn('❄️', 'Freeze', {
      onClick: async () => {
        if (!clip || !compositor) return;
        const file = await compositor.captureFrameFile();
        const media = await uploadMediaFile(file, 'freeze');
        addMediaItem(media);
        snapshotUndo();
        const idx = store.project.clips.findIndex((c) => c.id === clip.id);
        const fClip = {
          id: uid('clip'),
          mediaId: media.id,
          name: 'Freeze Frame',
          inSec: 0,
          duration: 2.5,
          speed: 1,
          volume: 0,
          muted: true,
          filter: clip.filter || 'none',
          animation: 'zoom_in',
          transition: 'cut',
        };
        store.project.clips.splice(idx + 1, 0, fClip);
        store.selected = { type: 'clip', id: fClip.id };
        showToast('Freeze Frame inserted (2.5s)!');
        refresh();
      },
    });
    addBtn('🔊', 'Volume', { cls: param === 'volume' ? 'active' : '', onClick: () => { store.activeParam = param === 'volume' ? '' : 'volume'; refresh(); } });
    addBtn('✨', 'AI Restyle', { cls: 'ai-glow', onClick: () => clip && openAiModal('video', { editMediaId: clip.mediaId }) });
    addBtn('💄', 'Filters', { cls: param === 'filters' ? 'active' : '', onClick: () => { store.activeParam = param === 'filters' ? '' : 'filters'; refresh(); } });
    addBtn('🎛️', 'Adjust', { cls: param === 'adjust' ? 'active' : '', onClick: () => { store.activeParam = param === 'adjust' ? '' : 'adjust'; refresh(); } });
    addBtn('◀', 'Move L', { onClick: () => { if (clip && moveClipOrder(clip.id, -1)) refresh(); } });
    addBtn('▶', 'Move R', { onClick: () => { if (clip && moveClipOrder(clip.id, 1)) refresh(); } });
    addBtn('⇄', 'Flip', { onClick: () => { if (clip) { snapshotUndo(); clip.flipH = !clip.flipH; refresh(); } } });
    addBtn('↻', 'Rotate', { onClick: () => { if (clip) { snapshotUndo(); clip.rotate = ((clip.rotate || 0) + 90) % 360; refresh(); } } });
    addBtn('⏪', 'Reverse', { cls: clip?.reverse ? 'active' : '', onClick: () => { if (clip) { snapshotUndo(); clip.reverse = !clip.reverse; refresh(); } } });
    addBtn('❐', 'Duplicate', {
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
    addBtn('🗑', 'Delete', {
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
    addBtn('‹', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('🎵', 'Sounds', { onClick: () => openMediaModal('audio') });
    addBtn('🗣️', 'AI Voice', { cls: 'ai-glow', onClick: () => openAiModal('tts') });
    addBtn(isRec ? '⏹' : '🎙️', isRec ? 'Stop' : 'Record', { cls: isRec ? 'danger' : '', onClick: () => toggleMicRecord(refresh, showToast) });
    if (selType === 'audio' && sel) {
      addBtn('🥁', 'Beats', {
        cls: 'ai-glow',
        onClick: () => {
          const media = store.mediaMap.get(sel.mediaId);
          const beats = generateBeatMarkersForAudio(sel, media);
          showToast(`Detected ${beats.length} beat markers!`);
          refresh();
        },
      });
      addBtn('✂️', 'Cut to Beat', {
        onClick: () => {
          if (!sel.beats?.length) generateBeatMarkersForAudio(sel, store.mediaMap.get(sel.mediaId));
          if (syncClipsToAudioBeats(sel)) showToast('Clips synced to audio beats!');
          refresh();
        },
      });
      addBtn('🔊', 'Volume', { cls: param === 'aud_vol' ? 'active' : '', onClick: () => { store.activeParam = param === 'aud_vol' ? '' : 'aud_vol'; refresh(); } });
      addBtn('〰️', 'Fade', { cls: param === 'aud_fade' ? 'active' : '', onClick: () => { store.activeParam = param === 'aud_fade' ? '' : 'aud_fade'; refresh(); } });
      addBtn('🗑', 'Delete', {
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
    addBtn('‹', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('T+', 'Add text', { onClick: () => { addTextLayer('Tap to Edit', 'box'); store.activeParam = 'text_edit'; refresh(); } });
    addBtn('💬', 'Auto captions', { cls: 'ai-glow', onClick: () => runAutoCaptions(refresh, showToast) });
    addBtn('😎', 'Stickers', { cls: param === 'stickers' ? 'active' : '', onClick: () => { store.activeParam = param === 'stickers' ? '' : 'stickers'; refresh(); } });
    if ((selType === 'text' || selType === 'sticker') && sel) {
      addBtn('🎨', 'Style', { cls: param === 'text_edit' ? 'active' : '', onClick: () => { store.activeParam = param === 'text_edit' ? '' : 'text_edit'; refresh(); } });
      addBtn('🗑', 'Delete', {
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
    addBtn('‹', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('🎬', 'Script Video', { cls: 'ai-glow', onClick: () => openAiModal('director') });
    addBtn('✨', 'AI Video', { cls: 'ai-glow', onClick: () => openAiModal('video') });
    addBtn('💬', 'Auto Captions', { onClick: () => runAutoCaptions(refresh, showToast) });
    addBtn('🗣️', 'AI Voice', { onClick: () => openAiModal('tts') });
    addBtn('🖼️', 'AI Image', { onClick: () => openAiModal('image') });
  } else if (menu === 'pip') {
    addBtn('‹', 'Back', { cls: 'back-btn', onClick: () => { store.menuLevel = 'root'; store.activeParam = ''; refresh(); } });
    addBtn('➕', 'Add overlay', { onClick: () => openMediaModal('pip') });
    if (selType === 'pip' && sel) {
      addBtn('🟩', 'Chroma key', { cls: sel.chromaGreen ? 'active' : '', onClick: () => { snapshotUndo(); sel.chromaGreen = !sel.chromaGreen; refresh(); } });
      addBtn('🔍', 'Size', { cls: param === 'pip_size' ? 'active' : '', onClick: () => { store.activeParam = param === 'pip_size' ? '' : 'pip_size'; refresh(); } });
      addBtn('🗑', 'Delete', {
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

  // 2) Render Compact CapCut Parameter Sheet ONLY when an active parameter panel is open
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

  if (param === 'ratio') {
    return showSheet('Format & Background', (root) => {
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

  if (param === 'filters') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Filters', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      FILTERS.forEach((f) => {
        row.appendChild(chip(f.label, (clip.filter || 'none') === f.id, () => { snapshotUndo(); clip.filter = f.id; refresh(); }));
      });
      root.appendChild(row);
    });
  }

  if (param === 'adjust') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Color Adjust', (root) => {
      root.appendChild(sliderRow('Brightness', clip.brightness ?? 0, -0.4, 0.4, 0.05, (v) => { clip.brightness = v; refresh(false); }));
      root.appendChild(sliderRow('Contrast', clip.contrast ?? 1, 0.6, 1.7, 0.05, (v) => { clip.contrast = v; refresh(false); }));
      root.appendChild(sliderRow('Saturate', clip.saturation ?? 1, 0, 1.9, 0.05, (v) => { clip.saturation = v; refresh(false); }));
    });
  }

  if (param === 'speed') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Speed', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      [0.5, 1, 1.5, 2, 3].forEach((sp) => {
        row.appendChild(chip(`${sp}x`, Number(clip.speed || 1) === sp, () => { snapshotUndo(); clip.speed = sp; refresh(); }));
      });
      root.appendChild(row);
      root.appendChild(sliderRow('Custom', clip.speed ?? 1, 0.25, 3, 0.25, (v) => { clip.speed = v; refresh(true); }));
    });
  }

  if (param === 'vfx') {
    return showSheet('Video Effects (VFX)', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      VFX_LIST.forEach((v) => {
        row.appendChild(chip(v.label, (store.project.vfx || 'none') === v.id, () => {
          snapshotUndo();
          store.project.vfx = v.id;
          refresh();
        }));
      });
      root.appendChild(row);
    });
  }

  if (param === 'anim') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Clip Animation', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      ANIMATIONS.forEach((a) => {
        row.appendChild(chip(a.label, (clip.animation || 'none') === a.id, () => {
          snapshotUndo();
          clip.animation = a.id;
          refresh();
        }));
      });
      root.appendChild(row);
    });
  }

  if (param === 'volume') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) return paramSheet.classList.add('hidden');
    return showSheet('Clip Volume', (root) => {
      root.appendChild(sliderRow('Volume', clip.volume ?? 1, 0, 2, 0.05, (v) => { clip.volume = v; refresh(false); }));
    });
  }

  if (param === 'transition' && selType === 'clip' && sel) {
    return showSheet('Transition', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      TRANSITIONS.forEach((tr) => {
        row.appendChild(chip(tr.toUpperCase(), (sel.transition || 'cut') === tr, () => { snapshotUndo(); sel.transition = tr; refresh(); }));
      });
      root.appendChild(row);
    });
  }

  if (param === 'stickers') {
    return showSheet('Stickers', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      STICKERS.forEach((em) => {
        const b = chip(em, false, () => { addStickerLayer(em); refresh(); });
        b.style.fontSize = '18px';
        row.appendChild(b);
      });
      root.appendChild(row);
    });
  }

  if (param === 'text_edit' && (selType === 'text' || selType === 'sticker') && sel) {
    return showSheet(selType === 'sticker' ? 'Sticker Size' : 'Edit Text', (root) => {
      if (selType === 'text') {
        const inpRow = document.createElement('div');
        inpRow.className = 'ctrl-row';
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = sel.text || '';
        inp.addEventListener('input', () => { sel.text = inp.value; refresh(false); });
        inpRow.appendChild(inp);
        root.appendChild(inpRow);

        const sRow = document.createElement('div');
        sRow.className = 'chip-row';
        ['bold', 'box', 'neon', 'karaoke'].forEach((st) => {
          sRow.appendChild(chip(st.toUpperCase(), sel.style === st, () => {
            snapshotUndo();
            sel.style = st;
            sel.bgColor = st === 'box' ? '#000000' : '';
            refresh();
          }));
        });
        root.appendChild(sRow);
      }
      root.appendChild(sliderRow('Scale', sel.scale ?? 1, 0.5, 2.4, 0.1, (v) => { sel.scale = v; refresh(false); }));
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

  if (param === 'pip_size' && selType === 'pip' && sel) {
    return showSheet('Overlay Scale', (root) => {
      root.appendChild(sliderRow('Scale', sel.scale ?? 0.36, 0.15, 0.9, 0.05, (v) => { sel.scale = v; refresh(false); }));
    });
  }

  paramSheet.classList.add('hidden');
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
    const scriptPrompt = window.prompt('Enter script or dialogue to generate CapCut captions:');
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
