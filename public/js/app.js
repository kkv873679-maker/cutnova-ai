import { apiJson, checkServerHealth, isServerOnline, uploadMediaFile } from './api.js';
import { Compositor, pauseAllMedia } from './compositor.js';
import { createModalController } from './aiModal.js';
import { renderInspector } from './inspector.js';
import {
  addAudioFromMedia,
  addClipFromMedia,
  addMediaItem,
  addPipFromMedia,
  fmtTime,
  getTotalDuration,
  redoProject,
  splitSelectedOrActiveClip,
  store,
  syncMediaLibrary,
  undoProject,
} from './state.js';
import { renderTimeline, updatePlayheadPosition } from './timeline.js';

const els = {
  titleInput: document.getElementById('projectTitleInput'),
  statusPill: document.getElementById('serverStatusPill'),
  resSelect: document.getElementById('resSelect'),
  canvas: document.getElementById('previewCanvas'),
  emptyHint: document.getElementById('emptyStageHint'),
  liveBadge: document.getElementById('liveBadge'),
  playBtn: document.getElementById('btnPlayPause'),
  curTime: document.getElementById('curTimeLbl'),
  totTime: document.getElementById('totTimeLbl'),
  timelineScroll: document.getElementById('timelineScroll'),
  timelineCanvas: document.getElementById('timelineCanvas'),
  rulerTrack: document.getElementById('rulerTrack'),
  trackV1: document.getElementById('trackV1'),
  trackPip: document.getElementById('trackPip'),
  trackText: document.getElementById('trackText'),
  trackSticker: document.getElementById('trackSticker'),
  trackAudio: document.getElementById('trackAudio'),
  playheadLine: document.getElementById('playheadLine'),
  inspectorDrawer: document.getElementById('inspectorDrawer'),
  inspectorTitle: document.getElementById('inspectorTitle'),
  inspectorBody: document.getElementById('inspectorBody'),
  bottomToolbar: document.getElementById('bottomToolbar'),
  filePicker: document.getElementById('filePicker'),
  modalBackdrop: document.getElementById('modalBackdrop'),
  modalTitle: document.getElementById('modalTitle'),
  modalContent: document.getElementById('modalContent'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

const compositor = new Compositor(els.canvas, () => {
  saveLocalDraft();
});

const modals = createModalController({
  modalBackdrop: els.modalBackdrop,
  modalTitle: els.modalTitle,
  modalContent: els.modalContent,
  refresh: (rebuild = true) => refreshAll(rebuild),
  showToast,
  compositor,
});

function saveLocalDraft() {
  try {
    localStorage.setItem('cutnova_active_project', JSON.stringify(store.project));
  } catch {
    // ignore quota errors
  }
}

function updateToolbarHighlight() {
  els.bottomToolbar.querySelectorAll('.tool-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === store.activeTool);
  });
}

function refreshAll(rebuildTimeline = true) {
  const hasContent =
    store.project.clips.length > 0 ||
    store.project.pips.length > 0 ||
    store.project.textLayers.length > 0;
  els.emptyHint.classList.toggle('hidden', hasContent);

  const isOverlaySel = ['text', 'sticker', 'pip'].includes(store.selected?.type);
  els.liveBadge.classList.toggle('hidden', !isOverlaySel);

  els.titleInput.value = store.project.title || 'My AI Reel';
  els.resSelect.value = store.project.resolution || '720p';

  const tot = getTotalDuration();
  if (store.playhead > tot) store.playhead = tot;
  els.curTime.textContent = fmtTime(store.playhead);
  els.totTime.textContent = fmtTime(tot);
  els.playBtn.textContent = store.isPlaying ? '⏸' : '▶';

  if (rebuildTimeline) {
    renderTimeline({
      els,
      onSelect: (sel) => {
        store.selected = sel;
        if (sel.type === 'text') store.activeTool = 'text';
        else if (sel.type === 'sticker') store.activeTool = 'stickers';
        else if (sel.type === 'audio') store.activeTool = 'audio';
        else if (sel.type === 'pip') store.activeTool = 'pip';
        else if (sel.type === 'clip' && !['filters', 'transition'].includes(store.activeTool)) {
          store.activeTool = 'edit';
        }
        refreshAll(true);
      },
      onSeek: (sec) => {
        store.playhead = Math.max(0, Math.min(getTotalDuration(), sec));
        updatePlayheadPosition(els);
        els.curTime.textContent = fmtTime(store.playhead);
        compositor.renderFrame();
      },
      onTransitionClick: (clip) => {
        store.selected = { type: 'clip', id: clip.id };
        store.activeTool = 'transition';
        refreshAll(true);
      },
      onChange: () => refreshAll(true),
    });

    renderInspector({
      drawer: els.inspectorDrawer,
      titleEl: els.inspectorTitle,
      bodyEl: els.inspectorBody,
      refresh: (rebuild = true) => refreshAll(rebuild),
      showToast,
      openAiModal: modals.openAiModal,
      openMediaModal: modals.openMediaModal,
    });
  }

  updateToolbarHighlight();
  compositor.renderFrame();
  saveLocalDraft();
}

// Playback Animation Loop
let lastTick = 0;
function loop(ts) {
  if (store.isPlaying) {
    if (lastTick) {
      const dt = Math.min(0.1, (ts - lastTick) / 1000);
      const tot = getTotalDuration();
      store.playhead += dt;
      if (store.playhead >= tot) {
        store.playhead = 0;
        store.isPlaying = false;
        pauseAllMedia();
        els.playBtn.textContent = '▶';
      }
      updatePlayheadPosition(els);
      els.curTime.textContent = fmtTime(store.playhead);
      compositor.renderFrame();
    }
    lastTick = ts;
  } else {
    lastTick = 0;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Wire Top & Transport Buttons
els.titleInput.addEventListener('change', () => {
  store.project.title = els.titleInput.value.trim() || 'My AI Reel';
  saveLocalDraft();
});
els.resSelect.addEventListener('change', () => {
  store.project.resolution = els.resSelect.value;
  saveLocalDraft();
});

document.getElementById('btnProjects').onclick = () => modals.openProjectsModal();
document.getElementById('btnSettings').onclick = () => modals.openSettingsModal();
document.getElementById('btnExport').onclick = () => modals.runExportModal();
document.getElementById('btnQuickUpload').onclick = () => {
  els.filePicker.dataset.target = 'v1';
  els.filePicker.click();
};
document.getElementById('btnQuickAiReel').onclick = () => modals.openAiModal('director');

els.playBtn.onclick = () => {
  if (!store.project.clips.length && !store.project.audioTracks.length) {
    return showToast('Import media or generate an AI clip first!');
  }
  store.isPlaying = !store.isPlaying;
  if (!store.isPlaying) pauseAllMedia();
  els.playBtn.textContent = store.isPlaying ? '⏸' : '▶';
  compositor.renderFrame();
};

document.getElementById('btnUndo').onclick = () => {
  if (undoProject()) refreshAll(true);
  else showToast('Nothing to undo');
};
document.getElementById('btnRedo').onclick = () => {
  if (redoProject()) refreshAll(true);
  else showToast('Nothing to redo');
};
document.getElementById('btnSplit').onclick = () => {
  if (splitSelectedOrActiveClip()) {
    refreshAll(true);
    showToast('Clip split at playhead!');
  } else {
    showToast('Place playhead inside a clip to split');
  }
};
document.getElementById('btnZoomIn').onclick = () => {
  store.pxPerSec = Math.min(120, store.pxPerSec + 12);
  refreshAll(true);
};
document.getElementById('btnZoomOut').onclick = () => {
  store.pxPerSec = Math.max(18, store.pxPerSec - 10);
  refreshAll(true);
};
document.getElementById('btnCloseInspector').onclick = () => {
  els.inspectorDrawer.classList.add('hidden');
  store.activeTool = '';
  updateToolbarHighlight();
};

// Bottom Toolbar
els.bottomToolbar.querySelectorAll('.tool-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tool = btn.dataset.tool;
    if (tool === 'media') return modals.openMediaModal('v1');
    if (tool === 'ai_video') return modals.openAiModal('video');
    if (tool === 'ai_director') return modals.openAiModal('director');
    store.activeTool = tool;
    refreshAll(true);
  });
});

// File Picker Import
els.filePicker.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  const target = els.filePicker.dataset.target || 'v1';
  e.target.value = '';
  if (!files.length) return;

  showToast(`Importing ${files.length} file(s)...`);
  for (const f of files) {
    try {
      const media = await uploadMediaFile(f, 'upload');
      addMediaItem(media);
      if (target === 'pip' && media.kind !== 'audio') addPipFromMedia(media);
      else if (target === 'audio' || media.kind === 'audio') addAudioFromMedia(media);
      else addClipFromMedia(media);
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    }
  }
  refreshAll(true);
  showToast('Media imported to timeline!');
});

// Bootstrap
async function init() {
  const health = await checkServerHealth();
  if (isServerOnline()) {
    els.statusPill.textContent = health.hasGeminiKey ? 'AI + FFmpeg Ready' : 'FFmpeg Ready';
    els.statusPill.className = 'status-pill online';
    const mediaRes = await apiJson('/api/media').catch(() => ({ items: [] }));
    syncMediaLibrary(mediaRes.items || []);
  } else {
    els.statusPill.textContent = 'Web AI Studio';
    els.statusPill.className = 'status-pill online';
  }

  try {
    const saved = localStorage.getItem('cutnova_active_project');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.clips)) {
        store.project = parsed;
      }
    }
  } catch {
    // ignore corrupt draft
  }
  refreshAll(true);
}

init();
