import { apiJson, checkServerHealth, isServerOnline, resolveAssetUrl, uploadMediaFile } from './api.js';
import { Compositor, pauseAllMedia } from './compositor.js';
import { svgIcon } from './icons.js';
import { createModalController } from './aiModal.js';
import { renderCapCutControls } from './inspector.js';
import {
  addAudioFromMedia,
  addClipFromMedia,
  addMediaItem,
  addPipFromMedia,
  fmtTime,
  getTotalDuration,
  makeEmptyProject,
  redoProject,
  snapshotUndo,
  splitSelectedOrActiveClip,
  store,
  syncMediaLibrary,
  undoProject,
} from './state.js';
import { TEMPLATES, applyTemplateToProject } from './templates.js';
import { renderTimeline, updatePlayheadPosition } from './timeline.js';

const els = {
  homeView: document.getElementById('homeView'),
  editorView: document.getElementById('editorView'),
  statusPill: document.getElementById('serverStatusPill'),
  draftCountLbl: document.getElementById('draftCountLbl'),
  homeDraftsList: document.getElementById('homeDraftsList'),
  homeExportsSection: document.getElementById('homeExportsSection'),
  homeExportsList: document.getElementById('homeExportsList'),
  titleInput: document.getElementById('projectTitleInput'),
  resSelect: document.getElementById('resSelect'),
  canvas: document.getElementById('previewCanvas'),
  emptyHint: document.getElementById('emptyStageHint'),
  liveBadge: document.getElementById('liveBadge'),
  playBtn: document.getElementById('btnPlayPause'),
  curTime: document.getElementById('curTimeLbl'),
  totTime: document.getElementById('totTimeLbl'),
  muteBtn: document.getElementById('btnMuteAll'),
  timelineScroll: document.getElementById('timelineScroll'),
  timelineCanvas: document.getElementById('timelineCanvas'),
  rulerTrack: document.getElementById('rulerTrack'),
  trackV1: document.getElementById('trackV1'),
  trackPip: document.getElementById('trackPip'),
  trackOverlay: document.getElementById('trackOverlay'),
  trackAudio: document.getElementById('trackAudio'),
  playheadLine: document.getElementById('playheadLine'),
  paramSheet: document.getElementById('paramSheet'),
  paramTitle: document.getElementById('paramTitle'),
  paramBody: document.getElementById('paramBody'),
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

const compositor = new Compositor(els.canvas, () => saveDraftToList());

function openEditorView() {
  els.homeView.classList.add('hidden');
  els.editorView.classList.remove('hidden');
  refreshAll(true);
}

function openHomeView() {
  store.isPlaying = false;
  pauseAllMedia();
  saveDraftToList();
  els.editorView.classList.add('hidden');
  els.homeView.classList.remove('hidden');
  renderHomeDrafts();
}

const modals = createModalController({
  modalBackdrop: els.modalBackdrop,
  modalTitle: els.modalTitle,
  modalContent: els.modalContent,
  refresh: (rebuild = true) => {
    if (!els.editorView.classList.contains('hidden')) {
      refreshAll(rebuild);
    } else if (store.project.clips.length > 0 || store.project.textLayers.length > 0 || store.project.audioTracks.length > 0) {
      openEditorView();
    } else {
      renderHomeDrafts();
    }
  },
  showToast,
  compositor,
});

function loadLocalDrafts() {
  try {
    const raw = JSON.parse(localStorage.getItem('cutnova_drafts_v1') || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveDraftToList() {
  try {
    const p = { ...store.project, updatedAt: new Date().toISOString() };
    localStorage.setItem('cutnova_active_project', JSON.stringify(p));
    if (!p.clips.length && !p.textLayers.length && !p.audioTracks.length) return;
    const list = loadLocalDrafts().filter((x) => x.id !== p.id);
    list.unshift(p);
    localStorage.setItem('cutnova_drafts_v1', JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore storage quota
  }
}

async function renderHomeDrafts() {
  let drafts = loadLocalDrafts();
  if (isServerOnline()) {
    const srv = await apiJson('/api/projects').catch(() => ({ projects: [] }));
    const merged = new Map(drafts.map((d) => [d.id, d]));
    (srv.projects || []).forEach((p) => { if (!merged.has(p.id)) merged.set(p.id, p); });
    drafts = Array.from(merged.values());
  }
  els.draftCountLbl.textContent = String(drafts.length);
  els.homeDraftsList.innerHTML = '';
  if (!drafts.length) {
    const empty = document.createElement('div');
    empty.className = 'progress-box';
    empty.style.color = '#8a8f9e';
    empty.textContent = 'No projects yet — tap "New project" or try an AI Studio tool above!';
    els.homeDraftsList.appendChild(empty);
  } else {
    drafts.forEach((d) => {
      const card = document.createElement('div');
      card.className = 'draft-card';
      const firstClip = (d.clips || [])[0];
      const media = firstClip ? store.mediaMap.get(firstClip.mediaId) : null;
      const thumb = document.createElement('div');
      thumb.className = 'draft-thumb';
      if (media?.thumbUrl) thumb.style.backgroundImage = `url("${resolveAssetUrl(media.thumbUrl)}")`;
      else thumb.textContent = '🎬';
      const info = document.createElement('div');
      info.className = 'draft-info';
      const dt = d.updatedAt ? new Date(d.updatedAt).toLocaleDateString() : 'Draft';
      info.innerHTML = `<strong>${d.title || 'Project'}</strong><small>${d.aspectRatio || '9:16'} • ${(d.clips || []).length} clips • ${dt}</small>`;
      const del = document.createElement('button');
      del.className = 'draft-del';
      del.textContent = '🗑';
      del.onclick = async (e) => {
        e.stopPropagation();
        const next = loadLocalDrafts().filter((x) => x.id !== d.id);
        localStorage.setItem('cutnova_drafts_v1', JSON.stringify(next));
        if (isServerOnline()) await apiJson(`/api/projects/${d.id}`, { method: 'DELETE' }).catch(() => {});
        renderHomeDrafts();
      };
      card.append(thumb, info, del);
      card.onclick = () => {
        store.project = d;
        store.selected = null;
        store.menuLevel = 'root';
        store.activeParam = '';
        store.playhead = 0;
        openEditorView();
      };
      els.homeDraftsList.appendChild(card);
    });
  }

  if (isServerOnline()) {
    const ex = await apiJson('/api/exports').catch(() => ({ exports: [] }));
    const list = ex.exports || [];
    els.homeExportsSection.classList.toggle('hidden', !list.length);
    els.homeExportsList.innerHTML = '';
    list.slice(0, 5).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'draft-card';
      row.innerHTML = `<div class="draft-thumb">🎥</div><div class="draft-info"><strong>${item.name}</strong><small>${(item.size / (1024 * 1024)).toFixed(2)} MB MP4</small></div>`;
      const dl = document.createElement('a');
      dl.href = resolveAssetUrl(item.url);
      dl.download = item.name;
      dl.className = 'chip-btn active';
      dl.textContent = 'Save';
      dl.style.textDecoration = 'none';
      dl.onclick = (e) => e.stopPropagation();
      row.appendChild(dl);
      els.homeExportsList.appendChild(row);
    });
  }
}

function refreshAll(rebuildTimeline = true) {
  const hasContent =
    store.project.clips.length > 0 ||
    store.project.pips.length > 0 ||
    store.project.textLayers.length > 0;
  els.emptyHint.classList.toggle('hidden', hasContent);

  const isOverlaySel = ['text', 'sticker', 'pip'].includes(store.selected?.type);
  els.liveBadge.classList.toggle('hidden', !isOverlaySel);

  els.titleInput.value = store.project.title || 'New Project';
  els.resSelect.value = store.project.resolution || '720p';
  els.muteBtn.innerHTML = svgIcon(store.muteAll ? 'mute' : 'volume', 17);

  const tot = getTotalDuration();
  if (store.playhead > tot) store.playhead = tot;
  els.curTime.textContent = fmtTime(store.playhead).slice(0, 5);
  els.totTime.textContent = fmtTime(tot).slice(0, 5);
  els.playBtn.innerHTML = svgIcon(store.isPlaying ? 'pause' : 'play', 18);

  if (rebuildTimeline) {
    renderTimeline({
      els,
      onSelect: (sel) => {
        store.selected = sel;
        if (sel.type === 'text' || sel.type === 'sticker') store.menuLevel = 'text';
        else if (sel.type === 'audio') store.menuLevel = 'audio';
        else if (sel.type === 'pip') store.menuLevel = 'pip';
        else if (sel.type === 'clip') store.menuLevel = 'edit';
        store.activeParam = '';
        refreshAll(true);
      },
      onSeek: (sec) => {
        store.playhead = Math.max(0, Math.min(getTotalDuration(), sec));
        updatePlayheadPosition(els);
        els.curTime.textContent = fmtTime(store.playhead).slice(0, 5);
        compositor.renderFrame();
      },
      onTransitionClick: (clip) => {
        store.selected = { type: 'clip', id: clip.id };
        store.menuLevel = 'edit';
        store.activeParam = 'transition';
        refreshAll(true);
      },
      onAddClipClick: () => modals.openMediaModal('v1'),
      onAddAudioClick: () => {
        store.menuLevel = 'audio';
        modals.openMediaModal('audio');
      },
      onChange: () => refreshAll(true),
    });

    renderCapCutControls({
      toolbarEl: els.bottomToolbar,
      paramSheet: els.paramSheet,
      paramTitle: els.paramTitle,
      paramBody: els.paramBody,
      refresh: (rebuild = true) => refreshAll(rebuild),
      showToast,
      openAiModal: modals.openAiModal,
      openMediaModal: modals.openMediaModal,
      compositor,
    });
  }

  compositor.renderFrame();
  saveDraftToList();
}

// Playback Loop
let lastTick = 0;
function loop(ts) {
  if (store.isPlaying && !els.editorView.classList.contains('hidden')) {
    if (lastTick) {
      const dt = Math.min(0.1, (ts - lastTick) / 1000);
      const tot = getTotalDuration();
      store.playhead += dt;
      if (store.playhead >= tot) {
        store.playhead = 0;
        store.isPlaying = false;
        pauseAllMedia();
        els.playBtn.innerHTML = svgIcon('play', 18);
      }
      updatePlayheadPosition(els);
      els.curTime.textContent = fmtTime(store.playhead).slice(0, 5);
      compositor.renderFrame();
    }
    lastTick = ts;
  } else {
    lastTick = 0;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Home Events
document.getElementById('btnHeroNewProject').onclick = () => {
  store.project = makeEmptyProject('New Reel');
  store.selected = null;
  store.menuLevel = 'root';
  store.activeParam = '';
  store.playhead = 0;
  els.filePicker.dataset.target = 'v1';
  els.filePicker.click();
};
document.getElementById('btnHomeBlank').onclick = () => {
  store.project = makeEmptyProject('Blank Canvas');
  store.selected = null;
  store.menuLevel = 'root';
  store.activeParam = '';
  store.playhead = 0;
  openEditorView();
};
document.getElementById('btnHomeScriptVideo').onclick = () => {
  store.project = makeEmptyProject('AI Script Reel');
  modals.openAiModal('director');
};
document.getElementById('btnHomeTextVideo').onclick = () => {
  store.project = makeEmptyProject('AI Video Clip');
  modals.openAiModal('video');
};
document.getElementById('btnHomeCaptions').onclick = () => {
  store.project = makeEmptyProject('Caption Edit');
  openEditorView();
  store.menuLevel = 'text';
  refreshAll(true);
};
document.getElementById('btnHomeVoice').onclick = () => {
  store.project = makeEmptyProject('Voiceover Edit');
  modals.openAiModal('tts');
};
document.getElementById('btnHomeSettings').onclick = () => modals.openSettingsModal();
document.getElementById('navEditTab').onclick = () => switchHomePane('edit');
document.getElementById('navTemplatesTab').onclick = () => switchHomePane('templates');
document.getElementById('navAiTab').onclick = () => modals.openAiModal('director');
document.getElementById('navSettingsTab').onclick = () => modals.openSettingsModal();

function switchHomePane(tab) {
  const isTpl = tab === 'templates';
  document.getElementById('homeEditPane').classList.toggle('hidden', isTpl);
  document.getElementById('homeTemplatesPane').classList.toggle('hidden', !isTpl);
  document.getElementById('navEditTab').classList.toggle('active', !isTpl);
  document.getElementById('navTemplatesTab').classList.toggle('active', isTpl);
}

let pendingTemplate = null;
function renderHomeTemplates() {
  const grid = document.getElementById('homeTemplatesGrid');
  if (!grid) return;
  grid.innerHTML = '';
  TEMPLATES.forEach((tpl) => {
    const card = document.createElement('div');
    card.className = 'tpl-card';
    card.style.background = tpl.gradient;
    const stock = store.mediaMap.get(tpl.fallbackStock);
    if (stock?.url) {
      const vid = document.createElement('video');
      vid.className = 'tpl-bg-vid';
      vid.src = resolveAssetUrl(stock.url);
      vid.autoplay = true;
      vid.loop = true;
      vid.muted = true;
      vid.playsInline = true;
      card.appendChild(vid);
    }
    const meta = document.createElement('div');
    meta.innerHTML = `<span class="tpl-badge">${tpl.tag}</span><div class="tpl-meta" style="margin-top:16px;"><strong>${tpl.name}</strong><small>${tpl.duration} • ${tpl.clipsNeeded} clips</small></div>`;
    card.appendChild(meta);
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '6px';
    const useOwn = document.createElement('button');
    useOwn.className = 'tpl-use-btn';
    useOwn.textContent = 'Use Media';
    useOwn.onclick = (e) => {
      e.stopPropagation();
      pendingTemplate = tpl;
      els.filePicker.dataset.target = 'template';
      els.filePicker.click();
    };
    const autoUse = document.createElement('button');
    autoUse.className = 'tpl-use-btn';
    autoUse.style.background = '#00e5ff';
    autoUse.textContent = '1-Tap Studio';
    autoUse.onclick = (e) => {
      e.stopPropagation();
      if (applyTemplateToProject(tpl, [])) {
        openEditorView();
        showToast(`Loaded template: ${tpl.name}`);
      }
    };
    row.append(useOwn, autoUse);
    card.appendChild(row);
    grid.appendChild(card);
  });
}

// Editor Events
document.getElementById('btnBackHome').onclick = openHomeView;
document.getElementById('btnEditorSettings').onclick = () => modals.openSettingsModal();
document.getElementById('btnExport').onclick = () => modals.runExportModal();
document.getElementById('btnQuickUpload').onclick = () => {
  els.filePicker.dataset.target = 'v1';
  els.filePicker.click();
};
els.titleInput.addEventListener('change', () => {
  store.project.title = els.titleInput.value.trim() || 'New Project';
  saveDraftToList();
});
els.resSelect.addEventListener('change', () => {
  store.project.resolution = els.resSelect.value;
  saveDraftToList();
});

els.playBtn.onclick = () => {
  if (!store.project.clips.length && !store.project.audioTracks.length) {
    return showToast('Tap + to add video or use AI Tools!');
  }
  store.isPlaying = !store.isPlaying;
  if (!store.isPlaying) pauseAllMedia();
  els.playBtn.innerHTML = svgIcon(store.isPlaying ? 'pause' : 'play', 18);
  compositor.renderFrame();
};

els.muteBtn.onclick = () => {
  snapshotUndo();
  store.muteAll = !store.muteAll;
  store.project.clips.forEach((c) => { c.muted = store.muteAll; });
  refreshAll(true);
  showToast(store.muteAll ? 'Clip audio muted' : 'Clip audio unmuted');
};

document.getElementById('btnUndo').onclick = () => { if (undoProject()) refreshAll(true); else showToast('Nothing to undo'); };
document.getElementById('btnRedo').onclick = () => { if (redoProject()) refreshAll(true); else showToast('Nothing to redo'); };
document.getElementById('btnSplitQuick').onclick = () => {
  if (splitSelectedOrActiveClip()) { refreshAll(true); showToast('Split!'); }
  else showToast('Move playhead inside a clip to split');
};
document.getElementById('btnZoomToggle').onclick = () => {
  store.pxPerSec = store.pxPerSec >= 75 ? 32 : store.pxPerSec + 20;
  refreshAll(true);
};
document.getElementById('btnCloseParam').onclick = () => {
  store.activeParam = '';
  refreshAll(true);
};

// File Picker Import
els.filePicker.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  const target = els.filePicker.dataset.target || 'v1';
  e.target.value = '';
  if (!files.length) return;

  showToast(`Importing ${files.length} file(s)...`);
  const uploadedList = [];
  for (const f of files) {
    try {
      const media = await uploadMediaFile(f, 'upload');
      addMediaItem(media);
      uploadedList.push(media);
      if (target !== 'template') {
        if (target === 'pip' && media.kind !== 'audio') addPipFromMedia(media);
        else if (target === 'audio' || media.kind === 'audio') addAudioFromMedia(media);
        else addClipFromMedia(media);
      }
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    }
  }
  if (target === 'template' && pendingTemplate) {
    applyTemplateToProject(pendingTemplate, uploadedList.filter((m) => m.kind !== 'audio'));
    pendingTemplate = null;
  }
  openEditorView();
  showToast('Media added!');
});

// Bootstrap
async function init() {
  document.querySelectorAll('.ico-slot[data-icon]').forEach((el) => {
    el.innerHTML = svgIcon(el.dataset.icon, 18);
  });

  try {
    const manifestRes = await fetch('packs/manifest.json');
    if (manifestRes.ok) {
      const pack = await manifestRes.json();
      if (Array.isArray(pack.items)) syncMediaLibrary(pack.items);
      if (Array.isArray(pack.stickers)) store.stickerLibrary = pack.stickers;
      if (Array.isArray(pack.fonts)) store.fontLibrary = pack.fonts;
    }
  } catch {
    // offline fallback if manifest absent
  }

  const health = await checkServerHealth();
  if (isServerOnline()) {
    els.statusPill.textContent = health.hasGeminiKey ? 'AI + FFmpeg Live' : 'FFmpeg Live';
    els.statusPill.className = 'status-pill online';
    const mediaRes = await apiJson('/api/media').catch(() => ({ items: [] }));
    syncMediaLibrary(mediaRes.items || []);
  } else {
    els.statusPill.textContent = 'Web AI Studio';
    els.statusPill.className = 'status-pill online';
  }
  renderHomeTemplates();
  renderHomeDrafts();
}

init();
