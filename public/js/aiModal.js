import { apiJson, checkServerHealth, isServerOnline, pollJob, resolveAssetUrl } from './api.js';
import {
  browserAiDirector,
  browserAiImage,
  browserAiTts,
  browserAiVideoGemini,
  browserGenerateMotionVideo,
  browserTestGeminiKey,
  getCustomBackendUrl,
  getLocalGeminiKey,
  setCustomBackendUrl,
  setLocalGeminiKey,
} from './browserAi.js';
import {
  addAudioFromMedia,
  addClipFromMedia,
  addMediaItem,
  addPipFromMedia,
  addTextLayer,
  getTotalDuration,
  makeEmptyProject,
  snapshotUndo,
  store,
  uid,
} from './state.js';

export function createModalController({ modalBackdrop, modalTitle, modalContent, refresh, showToast, compositor }) {
  const closeModal = () => modalBackdrop.classList.add('hidden');
  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  const openBox = (title, buildFn) => {
    modalTitle.textContent = title;
    modalContent.innerHTML = '';
    modalBackdrop.classList.remove('hidden');
    buildFn(modalContent, closeModal);
  };

  let previewAudio = null;
  let previewAudioId = null;

  const stopSoundPreview = () => {
    if (previewAudio) {
      previewAudio.pause();
      previewAudio = null;
      previewAudioId = null;
    }
  };

  function openMediaModal(target = 'v1', catFilter = 'All') {
    const isAud = target === 'audio' || target === 'sfx';
    const isFx = target === 'overlay_fx';
    const title = isAud ? 'Sounds & SFX Library' : isFx ? 'Pro Green Screen & VFX Overlays' : target === 'pip' ? 'Add Overlay (PIP)' : 'Stock & Phone Media';
    openBox(title, (root) => {
      const topRow = document.createElement('div');
      topRow.className = 'chip-row';
      const upBtn = document.createElement('button');
      upBtn.className = 'pill-btn cyan';
      upBtn.textContent = '+ Import From Device';
      upBtn.onclick = () => {
        stopSoundPreview();
        const picker = document.getElementById('filePicker');
        picker.dataset.target = target === 'sfx' ? 'audio' : target === 'overlay_fx' ? 'pip' : target;
        picker.click();
        closeModal();
      };
      const aiGenBtn = document.createElement('button');
      aiGenBtn.className = 'pill-btn pink';
      aiGenBtn.textContent = isAud ? 'AI Voiceover' : 'AI Video';
      aiGenBtn.onclick = () => { stopSoundPreview(); openAiModal(isAud ? 'tts' : 'video'); };
      topRow.append(upBtn, aiGenBtn);
      root.appendChild(topRow);

      if (isAud) {
        const catRow = document.createElement('div');
        catRow.className = 'chip-row';
        const defCat = target === 'sfx' && catFilter === 'All' ? 'SFX' : catFilter;
        ['All', 'Phonk', 'Vlog', 'Comedy', 'Cinema', 'Pop', 'Tech', 'SFX'].forEach((c) => {
          const b = document.createElement('button');
          b.className = `chip-btn${defCat === c ? ' active' : ''}`;
          b.textContent = c;
          b.onclick = () => { stopSoundPreview(); openMediaModal('audio', c); };
          catRow.appendChild(b);
        });
        root.appendChild(catRow);

        const items = store.mediaLibrary.filter((m) => {
          if (m.kind !== 'audio' && !m.hasAudio) return false;
          if (defCat === 'All') return true;
          return (m.category || 'Uploads') === defCat;
        });

        items.forEach((m) => {
          const row = document.createElement('div');
          row.className = 'sound-row';
          const playB = document.createElement('button');
          playB.className = `sound-play${previewAudioId === m.id ? ' playing' : ''}`;
          playB.textContent = previewAudioId === m.id ? '⏹' : '▶';
          playB.onclick = (e) => {
            e.stopPropagation();
            if (previewAudioId === m.id) {
              stopSoundPreview();
              playB.className = 'sound-play';
              playB.textContent = '▶';
              return;
            }
            stopSoundPreview();
            previewAudio = new Audio(resolveAssetUrl(m.url));
            previewAudioId = m.id;
            previewAudio.onended = () => { previewAudioId = null; playB.className = 'sound-play'; playB.textContent = '▶'; };
            previewAudio.play().catch(() => {});
            openMediaModal('audio', defCat);
          };

          const info = document.createElement('div');
          info.className = 'sound-info';
          info.innerHTML = `<strong>${m.name}</strong><small>${m.duration || 0}s${m.bpm ? ` • ${m.bpm} BPM` : ''} • ${m.category || 'Audio'}</small>`;

          const useB = document.createElement('button');
          useB.className = 'pill-btn cyan';
          useB.textContent = '+ Use';
          useB.onclick = () => {
            stopSoundPreview();
            addAudioFromMedia(m);
            closeModal();
            refresh();
            showToast(`Added ${m.name}`);
          };
          row.append(playB, info, useB);
          root.appendChild(row);
        });
        return;
      }

      const items = store.mediaLibrary.filter((m) => {
        if (m.kind === 'audio') return false;
        if (isFx) return Boolean(m.isOverlay);
        return true;
      });
      if (!items.length) {
        const empty = document.createElement('p');
        empty.style.color = '#8c96aa';
        empty.textContent = 'No media here yet — import from phone or generate with AI!';
        root.appendChild(empty);
        return;
      }

      const grid = document.createElement('div');
      grid.className = 'media-grid';
      items.forEach((m) => {
        const card = document.createElement('div');
        card.className = 'media-card';
        const thumb = document.createElement('div');
        thumb.className = 'media-thumb';
        if (m.thumbUrl) thumb.style.backgroundImage = `url("${resolveAssetUrl(m.thumbUrl)}")`;
        else thumb.textContent = m.kind === 'image' ? 'IMG' : 'VID';
        const dur = document.createElement('span');
        dur.className = 'media-dur';
        dur.textContent = `${Number(m.duration || 0).toFixed(1)}s`;
        thumb.appendChild(dur);
        const meta = document.createElement('div');
        meta.className = 'media-meta';
        meta.textContent = m.name;
        card.append(thumb, meta);
        card.onclick = () => {
          if (target === 'pip' || isFx) {
            const p = addPipFromMedia(m);
            if (m.chromaGreen) p.chromaGreen = true;
            if (m.id === 'ov_snow_sparkle' || m.id === 'ov_vhs_noise') {
              p.blend = 'screen';
              p.x = 0.5; p.y = 0.5; p.scale = 1.0;
            }
          } else {
            addClipFromMedia(m);
          }
          closeModal();
          refresh();
          showToast(`Added ${m.name}`);
        };
        grid.appendChild(card);
      });
      root.appendChild(grid);
    });
  }

  function openAiModal(tab = 'video', opts = {}) {
    openBox('CutNova AI Studio ✨', (root) => {
      const tabs = document.createElement('div');
      tabs.className = 'chip-row';
      [
        { id: 'video', label: 'AI Video' },
        { id: 'director', label: '1-Click AI Reel' },
        { id: 'tts', label: 'AI Voice (TTS)' },
        { id: 'image', label: 'AI Image' },
      ].forEach((t) => {
        const b = document.createElement('button');
        b.className = `chip-btn${tab === t.id ? ' active' : ''}`;
        b.textContent = t.label;
        b.onclick = () => openAiModal(t.id, opts);
        tabs.appendChild(b);
      });
      root.appendChild(tabs);

      if (!isServerOnline()) {
        const warn = document.createElement('div');
        warn.className = 'progress-box';
        warn.innerHTML = '<b>Browser Studio Mode:</b> Browser Motion AI + Gemini API Key work directly here! (Connect FFmpeg Server in ⚙️ Settings for HD MP4.)';
        root.appendChild(warn);
      }

      if (tab === 'video') {
        buildAiVideoForm(root, opts, closeModal, refresh, showToast);
      } else if (tab === 'director') {
        buildAiDirectorForm(root, closeModal, refresh, showToast);
      } else if (tab === 'tts') {
        buildAiTtsForm(root, closeModal, refresh, showToast);
      } else {
        buildAiImageForm(root, closeModal, refresh, showToast);
      }
    });
  }

  async function openSettingsModal() {
    let cur = { maskedKey: '', hasGeminiKey: Boolean(getLocalGeminiKey()) };
    if (isServerOnline()) {
      cur = await apiJson('/api/settings').catch(() => cur);
    }
    openBox('AI Engine Settings ⚙️', (root) => {
      const note = document.createElement('div');
      note.className = 'progress-box';
      note.innerHTML = `<b>Official Google Gemini API (<code>gemini-omni-1.1-flash</code>, <code>gemini-3.8-flash-tts</code>, <code>gemini-3.8-flash</code>):</b><br>` +
        `<span style="color:#8c96aa;font-size:12px;">Apni Google AI Studio key daalein. Bina key ke bhi <b>Local Motion AI</b> aur saare CapCut tools free kaam karte hain!</span>`;
      root.appendChild(note);

      const fKey = formField('GEMINI_API_KEY', 'password', getLocalGeminiKey(), cur.hasGeminiKey ? `Saved: ${cur.maskedKey || 'Local key active'}` : 'AIza...');
      const fBackend = formField('FFmpeg Backend URL (Optional — Render / Termux)', 'text', getCustomBackendUrl(), 'https://your-service.onrender.com');
      root.append(fKey.wrap, fBackend.wrap);

      const btnRow = document.createElement('div');
      btnRow.className = 'chip-row';
      const saveBtn = document.createElement('button');
      saveBtn.className = 'pill-btn cyan';
      saveBtn.textContent = 'Save Settings';
      const testBtn = document.createElement('button');
      testBtn.className = 'pill-btn';
      testBtn.textContent = 'Test Gemini Key';
      const statusEl = document.createElement('div');
      statusEl.style.fontSize = '12px';

      saveBtn.onclick = async () => {
        try {
          const val = fKey.input.value.trim();
          setLocalGeminiKey(val);
          setCustomBackendUrl(fBackend.input.value.trim());
          await checkServerHealth();
          if (isServerOnline()) {
            const payload = val ? { geminiApiKey: val } : {};
            const res = await apiJson('/api/settings', { method: 'POST', body: JSON.stringify(payload) });
            statusEl.textContent = res.hasGeminiKey ? `Saved (${res.maskedKey})` : 'Saved!';
          } else {
            statusEl.textContent = val ? 'Saved Gemini Key in browser!' : 'Saved settings!';
          }
          statusEl.style.color = '#22d37a';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.style.color = '#fe2c55';
        }
      };

      testBtn.onclick = async () => {
        statusEl.textContent = 'Testing connection to Gemini 3.8 Flash...';
        statusEl.style.color = '#8c96aa';
        try {
          const val = fKey.input.value.trim();
          if (val) setLocalGeminiKey(val);
          const res = isServerOnline()
            ? await apiJson('/api/settings/test', { method: 'POST', body: JSON.stringify(val ? { geminiApiKey: val } : {}) })
            : await browserTestGeminiKey();
          statusEl.textContent = `Connected! Model ${res.model} replied: ${res.reply}`;
          statusEl.style.color = '#22d37a';
        } catch (err) {
          statusEl.textContent = err.message;
          statusEl.style.color = '#fe2c55';
        }
      };

      btnRow.append(saveBtn, testBtn);
      root.append(btnRow, statusEl);
    });
  }

  async function openProjectsModal() {
    let projects = [];
    let exports = [];
    if (isServerOnline()) {
      const pRes = await apiJson('/api/projects').catch(() => ({ projects: [] }));
      const eRes = await apiJson('/api/exports').catch(() => ({ exports: [] }));
      projects = pRes.projects || [];
      exports = eRes.exports || [];
    }
    openBox('Projects & Exports', (root) => {
      const top = document.createElement('div');
      top.className = 'chip-row';
      const newBtn = document.createElement('button');
      newBtn.className = 'pill-btn cyan';
      newBtn.textContent = '+ New Blank Project';
      newBtn.onclick = () => {
        snapshotUndo();
        store.project = makeEmptyProject(`Reel ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
        store.selected = null;
        store.playhead = 0;
        closeModal();
        refresh();
      };
      const saveBtn = document.createElement('button');
      saveBtn.className = 'pill-btn';
      saveBtn.textContent = '💾 Save Current Project';
      saveBtn.onclick = async () => {
        await apiJson('/api/projects', { method: 'POST', body: JSON.stringify(store.project) });
        showToast('Project saved!');
        openProjectsModal();
      };
      top.append(newBtn, saveBtn);
      root.appendChild(top);

      if (projects.length) {
        const h = document.createElement('div');
        h.innerHTML = '<b>Saved Projects</b>';
        root.appendChild(h);
        projects.forEach((p) => {
          const row = document.createElement('div');
          row.className = 'progress-box';
          row.style.display = 'flex';
          row.style.justifyContent = 'space-between';
          row.style.alignItems = 'center';
          row.innerHTML = `<div><b>${p.title}</b><div style="font-size:11px;color:#8c96aa;">${p.aspectRatio} • ${(p.clips || []).length} clips</div></div>`;
          const openBtn = document.createElement('button');
          openBtn.className = 'chip-btn active';
          openBtn.textContent = 'Open';
          openBtn.onclick = () => {
            store.project = p;
            store.selected = null;
            store.playhead = 0;
            closeModal();
            refresh();
          };
          row.appendChild(openBtn);
          root.appendChild(row);
        });
      }

      if (exports.length) {
        const h2 = document.createElement('div');
        h2.innerHTML = '<b>Recent Rendered MP4s</b>';
        root.appendChild(h2);
        exports.slice(0, 8).forEach((ex) => {
          const row = document.createElement('div');
          row.className = 'progress-box';
          row.style.display = 'flex';
          row.style.justifyContent = 'space-between';
          row.style.alignItems = 'center';
          const mb = (ex.size / (1024 * 1024)).toFixed(2);
          row.innerHTML = `<div style="overflow:hidden;text-overflow:ellipsis;"><b>${ex.name}</b><div style="font-size:11px;color:#8c96aa;">${mb} MB</div></div>`;
          const dl = document.createElement('a');
          dl.href = resolveAssetUrl(ex.url);
          dl.download = ex.name;
          dl.className = 'chip-btn active';
          dl.textContent = 'Download';
          dl.style.textDecoration = 'none';
          row.appendChild(dl);
          root.appendChild(row);
        });
      }
    });
  }

  async function runExportModal() {
    if (!store.project.clips.length) {
      showToast('Add at least 1 clip before exporting!');
      return;
    }
    openBox('Exporting Video…', async (root) => {
      const box = document.createElement('div');
      box.className = 'progress-box';
      const msg = document.createElement('div');
      msg.textContent = 'Starting renderer...';
      const track = document.createElement('div');
      track.className = 'progress-track';
      const fill = document.createElement('div');
      fill.className = 'progress-fill';
      track.appendChild(fill);
      box.append(msg, track);
      root.appendChild(box);

      try {
        let output;
        if (isServerOnline()) {
          await apiJson('/api/projects', { method: 'POST', body: JSON.stringify(store.project) }).catch(() => {});
          const { jobId } = await apiJson('/api/export', {
            method: 'POST',
            body: JSON.stringify({ project: store.project }),
          });
          output = await pollJob(jobId, (j) => {
            fill.style.width = `${j.progress || 10}%`;
            msg.textContent = `${j.progress || 10}% — ${j.message || 'Rendering'}`;
          });
        } else {
          msg.textContent = 'Offline Browser Recorder Mode (WebM)...';
          output = await compositor.exportOfflineWebm((pct) => {
            fill.style.width = `${pct}%`;
            msg.textContent = `Recording ${pct}%...`;
          });
        }

        fill.style.width = '100%';
        msg.textContent = `Ready! (${(output.size / (1024 * 1024)).toFixed(2)} MB)`;

        const video = document.createElement('video');
        video.src = resolveAssetUrl(output.url);
        video.controls = true;
        video.playsInline = true;
        video.style.width = '100%';
        video.style.maxHeight = '300px';
        video.style.borderRadius = '10px';
        video.style.background = '#000';

        const dl = document.createElement('a');
        dl.href = resolveAssetUrl(output.url);
        dl.download = output.name;
        dl.className = 'pill-btn cyan';
        dl.textContent = `⬇ Download ${output.name}`;
        dl.style.textAlign = 'center';
        dl.style.textDecoration = 'none';
        dl.style.padding = '10px';

        root.append(video, dl);
      } catch (err) {
        msg.textContent = `Export error: ${err.message}`;
        msg.style.color = '#fe2c55';
      }
    });
  }

  return { openMediaModal, openAiModal, openSettingsModal, openProjectsModal, runExportModal };
}

function buildAiVideoForm(root, opts, closeModal, refresh, showToast) {
  const fPrompt = formField(
    opts.editMediaId ? 'Edit Prompt (Gemini Omni Video Edit)' : 'Describe Your Video',
    'textarea',
    opts.editMediaId ? 'Transform style to vibrant anime, keep everything else the same' : '',
    'e.g. A dramatic drone shot of a rainy neon street in Mumbai at night'
  );
  const fEngine = selectField('AI Engine', [
    { v: 'local', l: 'Local Motion AI (FREE, Offline, Fast)' },
    { v: 'gemini', l: 'Gemini Omni 1.1 Flash (Uses Your API Key)' },
  ]);
  const fTheme = selectField('Visual Style (Local Motion)', [
    { v: 'neon_cyber', l: 'Cyber Neon Glow' },
    { v: 'cartoon_pappu', l: '2D Cartoon Comedy (Pappu)' },
    { v: 'cinema_gold', l: 'Cinematic Gold' },
    { v: 'product_promo', l: 'Product Promo Studio' },
  ]);
  const fDur = selectField('Duration', [
    { v: '5', l: '5 seconds' },
    { v: '8', l: '8 seconds' },
    { v: '10', l: '10 seconds' },
  ]);

  if (opts.editMediaId) fEngine.input.value = 'gemini';

  const status = document.createElement('div');
  status.style.fontSize = '12px';

  const goBtn = document.createElement('button');
  goBtn.className = 'pill-btn cyan';
  goBtn.style.padding = '10px';
  goBtn.textContent = '✨ Generate & Add to Timeline';
  goBtn.onclick = async () => {
    const prompt = fPrompt.input.value.trim();
    if (!prompt) return showToast('Enter a prompt!');
    goBtn.disabled = true;
    status.textContent = 'Starting AI Video Engine...';
    try {
      let media = null;
      if (isServerOnline()) {
        const { jobId } = await apiJson('/api/ai/video', {
          method: 'POST',
          body: JSON.stringify({
            prompt,
            engine: fEngine.input.value,
            theme: fTheme.input.value,
            duration: Number(fDur.input.value),
            aspectRatio: store.project.aspectRatio,
            editMediaId: opts.editMediaId || null,
          }),
        });
        const res = await pollJob(jobId, (j) => {
          status.textContent = `${j.progress || 20}% — ${j.message}`;
        });
        media = res?.media;
      } else {
        media =
          fEngine.input.value === 'gemini'
            ? await browserAiVideoGemini(prompt, store.project.aspectRatio, Number(fDur.input.value))
            : await browserGenerateMotionVideo({
                prompt,
                theme: fTheme.input.value,
                aspectRatio: store.project.aspectRatio,
                duration: Number(fDur.input.value),
              });
      }
      if (media) {
        addMediaItem(media);
        addClipFromMedia(media);
        closeModal();
        refresh();
        showToast('AI Video added to timeline!');
      }
    } catch (err) {
      status.textContent = err.message;
      status.style.color = '#fe2c55';
    } finally {
      goBtn.disabled = false;
    }
  };

  root.append(fPrompt.wrap, fEngine.wrap, fTheme.wrap, fDur.wrap, goBtn, status);
}

function buildAiDirectorForm(root, closeModal, refresh, showToast) {
  const fTopic = formField(
    'Reel Idea / Script Topic',
    'textarea',
    '',
    'e.g. Pappu ke exam se pehle stationery ki shopping comic reel for KK Stationery'
  );
  const fLang = selectField('Language', [
    { v: 'Hinglish', l: 'Hinglish (Hindi + English)' },
    { v: 'Hindi', l: 'Hindi (Devanagari)' },
    { v: 'English', l: 'English' },
  ]);
  const fTheme = selectField('Visual Style', [
    { v: 'cartoon_pappu', l: '2D Cartoon Comedy Reel' },
    { v: 'neon_cyber', l: 'Neon Viral Reel' },
    { v: 'cinema_gold', l: 'Cinematic Story' },
    { v: 'product_promo', l: 'Shop / Product Ad' },
  ]);
  const status = document.createElement('div');
  status.style.fontSize = '12px';

  const runBtn = document.createElement('button');
  runBtn.className = 'pill-btn pink';
  runBtn.style.padding = '10px';
  runBtn.textContent = '🎬 Auto-Create Complete Editable Reel';
  runBtn.onclick = async () => {
    const prompt = fTopic.input.value.trim();
    if (!prompt) return showToast('Enter a topic!');
    runBtn.disabled = true;
    try {
      status.textContent = '1/3 Writing storyboard & scenes...';
      const dir = isServerOnline()
        ? await apiJson('/api/ai/director', {
            method: 'POST',
            body: JSON.stringify({ prompt, language: fLang.input.value, duration: 12, theme: fTheme.input.value }),
          })
        : await browserAiDirector(prompt, fLang.input.value, 12, fTheme.input.value);
      const plan = dir.plan;
      const scenes = (plan.scenes || []).map((s) => s.caption || s.visualPrompt);
      const totalDur = Math.max(6, Math.min(18, (plan.scenes || []).reduce((acc, s) => acc + Number(s.duration || 3), 0)));

      status.textContent = '2/3 Generating motion video + animations...';
      let genMedia = null;
      if (isServerOnline()) {
        const { jobId } = await apiJson('/api/ai/video', {
          method: 'POST',
          body: JSON.stringify({
            prompt: plan.title || prompt,
            scenes,
            engine: 'local',
            theme: fTheme.input.value,
            duration: totalDur,
            aspectRatio: store.project.aspectRatio,
          }),
        });
        const vidRes = await pollJob(jobId, (j) => {
          status.textContent = `2/3 ${j.message}`;
        });
        genMedia = vidRes?.media;
      } else {
        genMedia = await browserGenerateMotionVideo({
          prompt: plan.title || prompt,
          scenes,
          theme: fTheme.input.value,
          aspectRatio: store.project.aspectRatio,
          duration: totalDur,
        });
      }

      snapshotUndo();
      store.project.title = plan.title || 'AI Director Reel';
      if (genMedia) {
        addMediaItem(genMedia);
        addClipFromMedia(genMedia);
      }

      // Add timed interactive captions from AI Director
      let tCur = 0;
      for (const sc of plan.scenes || []) {
        const sd = Number(sc.duration || 3);
        store.project.textLayers.push({
          id: uid('txt'),
          text: sc.caption || sc.voiceover,
          start: Number(tCur.toFixed(2)),
          end: Number((tCur + sd).toFixed(2)),
          x: 0.5,
          y: 0.16,
          fontSize: 40,
          scale: 1,
          color: '#ffffff',
          bgColor: '',
          style: 'karaoke',
        });
        tCur += sd;
      }

      // Optional Gemini TTS Voiceover if key saved
      status.textContent = '3/3 Checking AI Voiceover...';
      const voiceScript = (plan.scenes || []).map((s) => s.voiceover).filter(Boolean).join('. ');
      try {
        const ttsMedia = isServerOnline()
          ? (await apiJson('/api/ai/tts', { method: 'POST', body: JSON.stringify({ text: voiceScript, voice: 'Kore' }) })).media
          : getLocalGeminiKey()
            ? await browserAiTts(voiceScript, 'Kore')
            : null;
        if (ttsMedia) {
          addMediaItem(ttsMedia);
          addAudioFromMedia(ttsMedia);
        } else {
          const bgm = store.mediaLibrary.find((m) => m.kind === 'audio' && m.isSample);
          if (bgm) addAudioFromMedia(bgm);
        }
      } catch {
        const bgm = store.mediaLibrary.find((m) => m.kind === 'audio' && m.isSample);
        if (bgm) addAudioFromMedia(bgm);
      }

      closeModal();
      refresh();
      showToast('Full AI Reel built onto timeline!');
    } catch (err) {
      status.textContent = err.message;
      status.style.color = '#fe2c55';
    } finally {
      runBtn.disabled = false;
    }
  };

  root.append(fTopic.wrap, fLang.wrap, fTheme.wrap, runBtn, status);
}

function buildAiTtsForm(root, closeModal, refresh, showToast) {
  const fText = formField('Voiceover Script', 'textarea', '', 'Type Hindi or English dialogue for Gemini 3.8 Flash TTS...');
  const fVoice = selectField('Speaker Voice', [
    { v: 'Kore', l: 'Kore (Natural Bright)' },
    { v: 'Puck', l: 'Puck (Energetic Youth)' },
    { v: 'Aoede', l: 'Aoede (Warm Narrator)' },
    { v: 'Charon', l: 'Charon (Deep Cinematic)' },
  ]);
  const fStyle = formField('Style / Emotion', 'text', 'energetic, clear and friendly');
  const status = document.createElement('div');
  status.style.fontSize = '12px';

  const btn = document.createElement('button');
  btn.className = 'pill-btn cyan';
  btn.style.padding = '10px';
  btn.textContent = '🗣️ Generate Voiceover & Add to Audio Track';
  btn.onclick = async () => {
    const text = fText.input.value.trim();
    if (!text) return showToast('Enter text!');
    btn.disabled = true;
    status.textContent = 'Generating voiceover with Gemini 3.8 Flash TTS...';
    try {
      const media = isServerOnline()
        ? (await apiJson('/api/ai/tts', {
            method: 'POST',
            body: JSON.stringify({ text, voice: fVoice.input.value, style: fStyle.input.value }),
          })).media
        : await browserAiTts(text, fVoice.input.value, fStyle.input.value);
      if (media) {
        addMediaItem(media);
        addAudioFromMedia(media);
        addTextLayer(text.slice(0, 60), 'karaoke');
        closeModal();
        refresh();
        showToast('AI Voiceover added!');
      }
    } catch (err) {
      status.textContent = err.message;
      status.style.color = '#fe2c55';
    } finally {
      btn.disabled = false;
    }
  };
  root.append(fText.wrap, fVoice.wrap, fStyle.wrap, btn, status);
}

function buildAiImageForm(root, closeModal, refresh, showToast) {
  const fPrompt = formField('Image Prompt (Gemini 3.1 Flash Image)', 'textarea', '', 'e.g. Vibrant thumbnail illustration for school exam stationery sale');
  const status = document.createElement('div');
  status.style.fontSize = '12px';
  const btn = document.createElement('button');
  btn.className = 'pill-btn cyan';
  btn.style.padding = '10px';
  btn.textContent = '🖼️ Generate Image & Add to Timeline';
  btn.onclick = async () => {
    const prompt = fPrompt.input.value.trim();
    if (!prompt) return showToast('Enter prompt!');
    btn.disabled = true;
    status.textContent = 'Generating image...';
    try {
      const media = isServerOnline()
        ? (await apiJson('/api/ai/image', { method: 'POST', body: JSON.stringify({ prompt }) })).media
        : await browserAiImage(prompt);
      if (media) {
        addMediaItem(media);
        addClipFromMedia(media);
        closeModal();
        refresh();
        showToast('AI Image added!');
      }
    } catch (err) {
      status.textContent = err.message;
      status.style.color = '#fe2c55';
    } finally {
      btn.disabled = false;
    }
  };
  root.append(fPrompt.wrap, btn, status);
}

function formField(labelTxt, kind, value = '', placeholder = '') {
  const wrap = document.createElement('div');
  wrap.className = 'form-col';
  const lbl = document.createElement('label');
  lbl.textContent = labelTxt;
  const input = document.createElement(kind === 'textarea' ? 'textarea' : 'input');
  if (kind !== 'textarea') input.type = kind;
  else input.rows = 3;
  input.value = value;
  input.placeholder = placeholder;
  wrap.append(lbl, input);
  return { wrap, input };
}

function selectField(labelTxt, options) {
  const wrap = document.createElement('div');
  wrap.className = 'form-col';
  const lbl = document.createElement('label');
  lbl.textContent = labelTxt;
  const input = document.createElement('select');
  options.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.v;
    opt.textContent = o.l;
    input.appendChild(opt);
  });
  wrap.append(lbl, input);
  return { wrap, input };
}
