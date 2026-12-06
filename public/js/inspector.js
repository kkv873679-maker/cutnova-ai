import { apiJson, isServerOnline, uploadMediaFile } from './api.js';
import {
  addAudioFromMedia,
  addMediaItem,
  addStickerLayer,
  addTextLayer,
  findSelectedItem,
  snapshotUndo,
  splitSelectedOrActiveClip,
  store,
  uid,
} from './state.js';

const STICKER_LIST = ['🔥', '😂', '⚡', '❤️', '🚀', '💯', '🎬', '✨', '😱', '👑', '🎉', '📌'];
const FILTER_LIST = [
  { id: 'none', label: 'Normal' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'warm', label: 'Warm' },
  { id: 'cool', label: 'Arctic' },
  { id: 'cinema', label: 'TealGold' },
  { id: 'bw', label: 'B&W' },
  { id: 'vhs', label: 'VHS' },
  { id: 'neon', label: 'Neon' },
];

const TRANSITION_LIST = ['cut', 'fade', 'wipeleft', 'wiperight', 'slideup', 'zoomin', 'dissolve'];

let micRecorder = null;
let micChunks = [];

export function renderInspector({ drawer, titleEl, bodyEl, refresh, showToast, openAiModal, openMediaModal }) {
  const tool = store.activeTool;
  const sel = findSelectedItem();
  const selType = store.selected?.type;

  const open = (title, htmlBuilder) => {
    titleEl.textContent = title;
    bodyEl.innerHTML = '';
    drawer.classList.remove('hidden');
    htmlBuilder(bodyEl);
  };

  if (tool === 'ratio') {
    return open('Canvas Ratio & Background', (root) => {
      const rRow = document.createElement('div');
      rRow.className = 'chip-row';
      ['9:16', '16:9', '1:1', '4:5'].forEach((ar) => {
        const b = chip(ar, store.project.aspectRatio === ar, () => {
          snapshotUndo();
          store.project.aspectRatio = ar;
          refresh();
        });
        rRow.appendChild(b);
      });
      const bRow = document.createElement('div');
      bRow.className = 'chip-row';
      [
        { id: 'fit', label: 'Fit Black' },
        { id: 'fill', label: 'Fill Crop' },
        { id: 'blur', label: 'Blur BG' },
      ].forEach((m) => {
        bRow.appendChild(
          chip(m.label, store.project.bgMode === m.id, () => {
            snapshotUndo();
            store.project.bgMode = m.id;
            refresh();
          })
        );
      });
      root.append(rRow, bRow);
    });
  }

  if (tool === 'filters') {
    const clip = selType === 'clip' ? sel : store.project.clips[0];
    if (!clip) {
      return open('Filters & Adjust', (r) => r.append('Add a clip to apply filters.'));
    }
    return open(`Filter: ${clip.name || 'Clip'}`, (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      FILTER_LIST.forEach((f) => {
        row.appendChild(
          chip(f.label, (clip.filter || 'none') === f.id, () => {
            snapshotUndo();
            clip.filter = f.id;
            refresh();
          })
        );
      });
      root.appendChild(row);
      root.appendChild(sliderRow('Brightness', clip.brightness ?? 0, -0.4, 0.4, 0.05, (v) => { clip.brightness = v; refresh(false); }));
      root.appendChild(sliderRow('Contrast', clip.contrast ?? 1, 0.6, 1.7, 0.05, (v) => { clip.contrast = v; refresh(false); }));
      root.appendChild(sliderRow('Saturate', clip.saturation ?? 1, 0, 1.9, 0.05, (v) => { clip.saturation = v; refresh(false); }));
    });
  }

  if (tool === 'stickers') {
    return open('Stickers & Emoji', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      STICKER_LIST.forEach((em) => {
        const b = chip(em, false, () => {
          addStickerLayer(em);
          refresh();
        });
        b.style.fontSize = '18px';
        row.appendChild(b);
      });
      root.appendChild(row);
      if (selType === 'sticker' && sel) {
        root.appendChild(sliderRow('Size', sel.scale ?? 1, 0.4, 2.5, 0.1, (v) => { sel.scale = v; refresh(false); }));
        root.appendChild(deleteButton('Delete Sticker', () => {
          snapshotUndo();
          store.project.stickers = store.project.stickers.filter((x) => x.id !== sel.id);
          store.selected = null;
          refresh();
        }));
      }
    });
  }

  if (tool === 'text') {
    return open('Text & Auto-Captions', (root) => {
      const actions = document.createElement('div');
      actions.className = 'chip-row';
      actions.appendChild(chip('+ Add Text', false, () => { addTextLayer('New Caption', 'box'); refresh(); }));
      actions.appendChild(chip('+ Neon Title', false, () => { addTextLayer('NEON HOOK ⚡', 'neon'); refresh(); }));
      actions.appendChild(chip('✨ AI Auto-Captions', false, () => runAutoCaptions(refresh, showToast)));
      root.appendChild(actions);

      if (selType === 'text' && sel) {
        const inpRow = document.createElement('div');
        inpRow.className = 'ctrl-row';
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = sel.text || '';
        inp.addEventListener('input', () => {
          sel.text = inp.value;
          refresh(false);
        });
        inpRow.append(label('Text'), inp);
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
        root.appendChild(sliderRow('Size', sel.scale ?? 1, 0.5, 2.4, 0.1, (v) => { sel.scale = v; refresh(false); }));
        root.appendChild(deleteButton('Delete Text', () => {
          snapshotUndo();
          store.project.textLayers = store.project.textLayers.filter((x) => x.id !== sel.id);
          store.selected = null;
          refresh();
        }));
      }
    });
  }

  if (tool === 'audio') {
    return open('Audio, BGM & AI Voiceover', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      row.appendChild(chip('🎵 Built-in / Media Audio', false, () => openMediaModal('audio')));
      row.appendChild(chip('🤖 AI Voiceover (TTS)', false, () => openAiModal('tts')));

      const isRec = micRecorder && micRecorder.state === 'recording';
      const recBtn = chip(isRec ? '⏹ Stop Mic' : '🎙️ Record Voice', isRec, () => toggleMicRecord(refresh, showToast));
      row.appendChild(recBtn);
      root.appendChild(row);

      // Quick sample beats
      const samples = store.mediaLibrary.filter((m) => m.kind === 'audio').slice(0, 6);
      if (samples.length) {
        const sRow = document.createElement('div');
        sRow.className = 'chip-row';
        samples.forEach((m) => {
          sRow.appendChild(chip(`+ ${m.name}`, false, () => {
            addAudioFromMedia(m);
            showToast(`Added ${m.name}`);
            refresh();
          }));
        });
        root.appendChild(sRow);
      }

      if (selType === 'audio' && sel) {
        root.appendChild(sliderRow('Volume', sel.volume ?? 0.85, 0, 2, 0.05, (v) => { sel.volume = v; refresh(false); }));
        const fRow = document.createElement('div');
        fRow.className = 'chip-row';
        fRow.appendChild(chip('Fade In', Boolean(sel.fadeIn), () => { snapshotUndo(); sel.fadeIn = !sel.fadeIn; refresh(); }));
        fRow.appendChild(chip('Fade Out', Boolean(sel.fadeOut), () => { snapshotUndo(); sel.fadeOut = !sel.fadeOut; refresh(); }));
        fRow.appendChild(deleteButton('Remove Audio', () => {
          snapshotUndo();
          store.project.audioTracks = store.project.audioTracks.filter((x) => x.id !== sel.id);
          store.selected = null;
          refresh();
        }));
        root.appendChild(fRow);
      }
    });
  }

  if (tool === 'pip' || selType === 'pip') {
    return open('Overlay / Picture-in-Picture', (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      row.appendChild(chip('+ Add PIP Overlay', false, () => openMediaModal('pip')));
      if (selType === 'pip' && sel) {
        row.appendChild(chip('🟩 Chroma Key', Boolean(sel.chromaGreen), () => {
          snapshotUndo();
          sel.chromaGreen = !sel.chromaGreen;
          refresh();
        }));
        row.appendChild(deleteButton('Delete PIP', () => {
          snapshotUndo();
          store.project.pips = store.project.pips.filter((x) => x.id !== sel.id);
          store.selected = null;
          refresh();
        }));
      }
      root.appendChild(row);
      if (selType === 'pip' && sel) {
        root.appendChild(sliderRow('Scale', sel.scale ?? 0.36, 0.15, 0.9, 0.05, (v) => { sel.scale = v; refresh(false); }));
      }
    });
  }

  if (tool === 'transition' && selType === 'clip' && sel) {
    return open(`Transition into ${sel.name}`, (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      TRANSITION_LIST.forEach((tr) => {
        row.appendChild(chip(tr.toUpperCase(), (sel.transition || 'cut') === tr, () => {
          snapshotUndo();
          sel.transition = tr;
          refresh();
        }));
      });
      root.appendChild(row);
    });
  }

  // Default: Edit selected clip (or quick edit)
  if (selType === 'clip' && sel) {
    return open(`Clip: ${sel.name || 'Clip'}`, (root) => {
      const row = document.createElement('div');
      row.className = 'chip-row';
      row.appendChild(chip('✂️ Split', false, () => {
        if (!splitSelectedOrActiveClip()) showToast('Move playhead inside clip to split');
        refresh();
      }));
      row.appendChild(chip(sel.muted ? '🔇 Muted' : '🔊 Mute', Boolean(sel.muted), () => {
        snapshotUndo(); sel.muted = !sel.muted; refresh();
      }));
      row.appendChild(chip('⇄ Flip', Boolean(sel.flipH), () => {
        snapshotUndo(); sel.flipH = !sel.flipH; refresh();
      }));
      row.appendChild(chip(`↻ ${sel.rotate || 0}°`, Boolean(sel.rotate), () => {
        snapshotUndo(); sel.rotate = ((sel.rotate || 0) + 90) % 360; refresh();
      }));
      row.appendChild(chip('⏪ Reverse', Boolean(sel.reverse), () => {
        snapshotUndo(); sel.reverse = !sel.reverse; refresh();
      }));
      row.appendChild(chip('❐ Duplicate', false, () => {
        snapshotUndo();
        const idx = store.project.clips.findIndex((c) => c.id === sel.id);
        const copy = { ...JSON.parse(JSON.stringify(sel)), id: uid('clip') };
        store.project.clips.splice(idx + 1, 0, copy);
        store.selected = { type: 'clip', id: copy.id };
        refresh();
      }));
      row.appendChild(chip('✨ AI Restyle/Extend', false, () => openAiModal('video', { editMediaId: sel.mediaId })));
      row.appendChild(deleteButton('Delete', () => {
        snapshotUndo();
        store.project.clips = store.project.clips.filter((c) => c.id !== sel.id);
        store.selected = null;
        refresh();
      }));
      root.appendChild(row);
      root.appendChild(sliderRow('Speed', sel.speed ?? 1, 0.25, 3, 0.25, (v) => { sel.speed = v; refresh(false); }));
      root.appendChild(sliderRow('Volume', sel.volume ?? 1, 0, 2, 0.05, (v) => { sel.volume = v; refresh(false); }));
    });
  }

  drawer.classList.add('hidden');
}

function chip(text, active, onClick) {
  const b = document.createElement('button');
  b.className = `chip-btn${active ? ' active' : ''}`;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function deleteButton(text, onClick) {
  const b = document.createElement('button');
  b.className = 'chip-btn danger';
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function label(txt) {
  const l = document.createElement('label');
  l.textContent = txt;
  return l;
}

function sliderRow(name, val, min, max, step, onInput) {
  const row = document.createElement('div');
  row.className = 'ctrl-row';
  const lbl = label(`${name} (${Number(val).toFixed(2)})`);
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
    showToast('Recording Mic… Tap Stop Mic when done');
    refresh();
  } catch (err) {
    showToast(`Mic permission error: ${err.message}`);
  }
}

async function runAutoCaptions(refresh, showToast) {
  const clip = store.selected?.type === 'clip' ? findSelectedItem() : store.project.clips[0];
  if (!isServerOnline()) {
    addTextLayer('Auto Caption Line 1', 'box');
    refresh();
    return;
  }
  const scriptPrompt = !clip ? window.prompt('Enter script/dialogue to auto-split into captions:') : '';
  if (!clip && !scriptPrompt) return;
  try {
    showToast('Generating Auto Captions…');
    const data = await apiJson('/api/ai/captions', {
      method: 'POST',
      body: JSON.stringify({ mediaId: clip?.mediaId, text: scriptPrompt, duration: clip?.duration || 8 }),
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
          bgColor: '',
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
