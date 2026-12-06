import { resolveAssetUrl } from './api.js';
import { getTotalDuration, getV1Ranges, snapshotUndo, store } from './state.js';

export function renderTimeline({
  els,
  onSelect,
  onSeek,
  onTransitionClick,
  onAddClipClick,
  onAddAudioClick,
  onChange,
}) {
  const pxPerSec = store.pxPerSec;
  const v1Ranges = getV1Ranges();
  const v1EndSec = v1Ranges.length ? v1Ranges[v1Ranges.length - 1].end : 0;
  const tot = Math.max(8, getTotalDuration() + 3);
  const totalW = Math.max(els.timelineScroll.clientWidth || 320, Math.ceil(tot * pxPerSec) + 70);
  els.timelineCanvas.style.width = `${totalW}px`;

  // Ruler ticks
  els.rulerTrack.innerHTML = '';
  const stepSec = pxPerSec >= 60 ? 1 : 2;
  for (let s = 0; s <= Math.ceil(tot); s += stepSec) {
    const tick = document.createElement('div');
    tick.className = 'ruler-tick';
    tick.style.left = `${s * pxPerSec}px`;
    tick.textContent = `${s}s`;
    els.rulerTrack.appendChild(tick);
  }

  // Track V1 Clips + Repeating Filmstrips + Transitions + "+" Tile
  els.trackV1.innerHTML = '';
  v1Ranges.forEach((r) => {
    const c = r.clip;
    const media = store.mediaMap.get(c.mediaId);
    const isSel = store.selected?.type === 'clip' && store.selected.id === c.id;
    const el = document.createElement('div');
    el.className = `tl-clip${isSel ? ' selected' : ''}`;
    el.style.left = `${r.start * pxPerSec}px`;
    el.style.width = `${Math.max(24, r.dur * pxPerSec)}px`;
    if (media?.thumbUrl) {
      el.style.backgroundImage = `url("${resolveAssetUrl(media.thumbUrl)}")`;
    }
    el.title = c.name || 'Clip';

    if (isSel) {
      addTrimHandle(el, 'left', (dxSec) => {
        const maxShift = c.duration - 0.3;
        const delta = Math.max(-c.inSec, Math.min(maxShift, dxSec * Number(c.speed || 1)));
        c.inSec = Number((c.inSec + delta).toFixed(2));
        c.duration = Number((c.duration - delta).toFixed(2));
        onChange();
      });
      addTrimHandle(el, 'right', (dxSec) => {
        const nextDur = Math.max(0.3, c.duration + dxSec * Number(c.speed || 1));
        const maxDur = media?.kind === 'video' ? Math.max(0.4, media.duration - c.inSec) : 30;
        c.duration = Number(Math.min(maxDur, nextDur).toFixed(2));
        onChange();
      });
    }

    (Array.isArray(c.keyframes) ? c.keyframes : []).forEach((kf) => {
      const d = document.createElement('div');
      d.className = 'kf-diamond';
      d.style.left = `${Math.max(8, kf.t * pxPerSec)}px`;
      d.title = `Keyframe @ ${kf.t}s`;
      el.appendChild(d);
    });

    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('trim-handle')) return;
      onSelect({ type: 'clip', id: c.id });
    });
    els.trackV1.appendChild(el);

    if (r.index > 0) {
      const box = document.createElement('div');
      box.className = `trans-box${c.transition && c.transition !== 'cut' ? ' active' : ''}`;
      box.style.left = `${r.start * pxPerSec}px`;
      box.textContent = c.transition && c.transition !== 'cut' ? '◇' : '│';
      box.title = `Transition: ${c.transition || 'cut'}`;
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        onTransitionClick(c);
      });
      els.trackV1.appendChild(box);
    }
  });

  // White "+" Add Clip button right after last V1 clip (exact CapCut look)
  const addTile = document.createElement('button');
  addTile.className = 'tl-add-plus';
  addTile.style.left = `${Math.max(8, v1EndSec * pxPerSec + 10)}px`;
  addTile.textContent = '+';
  addTile.title = 'Add video / photo';
  addTile.addEventListener('click', onAddClipClick);
  els.trackV1.appendChild(addTile);

  // Track PIP
  els.trackPip.innerHTML = '';
  store.project.pips.forEach((p) => {
    const start = Number(p.start || 0);
    const dur = Number(p.duration || 3);
    const isSel = store.selected?.type === 'pip' && store.selected.id === p.id;
    els.trackPip.appendChild(
      makePill({
        label: `PIP: ${p.name || 'Overlay'}`,
        cls: `pip${isSel ? ' selected' : ''}`,
        leftPx: start * pxPerSec,
        widthPx: dur * pxPerSec,
        selected: isSel,
        onClick: () => onSelect({ type: 'pip', id: p.id }),
        onLeftTrim: (dx) => {
          const nextS = Math.max(0, start + dx);
          const diff = nextS - start;
          if (dur - diff >= 0.3) {
            p.start = Number(nextS.toFixed(2));
            p.duration = Number((dur - diff).toFixed(2));
            onChange();
          }
        },
        onRightTrim: (dx) => {
          p.duration = Number(Math.max(0.3, dur + dx).toFixed(2));
          onChange();
        },
      })
    );
  });

  // Combined Text + Sticker Track (Clean CapCut look)
  els.trackOverlay.innerHTML = '';
  store.project.textLayers.forEach((t) => {
    const start = Number(t.start || 0);
    const end = Math.max(start + 0.3, Number(t.end || start + 3));
    const isSel = store.selected?.type === 'text' && store.selected.id === t.id;
    els.trackOverlay.appendChild(
      makePill({
        label: `T  ${t.text}`,
        cls: `text${isSel ? ' selected' : ''}`,
        leftPx: start * pxPerSec,
        widthPx: (end - start) * pxPerSec,
        selected: isSel,
        onClick: () => onSelect({ type: 'text', id: t.id }),
        onLeftTrim: (dx) => {
          t.start = Number(Math.max(0, Math.min(end - 0.3, start + dx)).toFixed(2));
          onChange();
        },
        onRightTrim: (dx) => {
          t.end = Number(Math.max(start + 0.3, end + dx).toFixed(2));
          onChange();
        },
      })
    );
  });
  store.project.stickers.forEach((s) => {
    const start = Number(s.start || 0);
    const end = Math.max(start + 0.3, Number(s.end || start + 3));
    const isSel = store.selected?.type === 'sticker' && store.selected.id === s.id;
    els.trackOverlay.appendChild(
      makePill({
        label: s.text,
        cls: `sticker${isSel ? ' selected' : ''}`,
        leftPx: start * pxPerSec,
        widthPx: (end - start) * pxPerSec,
        selected: isSel,
        onClick: () => onSelect({ type: 'sticker', id: s.id }),
        onLeftTrim: (dx) => {
          s.start = Number(Math.max(0, Math.min(end - 0.3, start + dx)).toFixed(2));
          onChange();
        },
        onRightTrim: (dx) => {
          s.end = Number(Math.max(start + 0.3, end + dx).toFixed(2));
          onChange();
        },
      })
    );
  });

  // Track Audio + "+ Add audio" pill when empty
  els.trackAudio.innerHTML = '';
  if (!store.project.audioTracks.length) {
    const addAud = document.createElement('button');
    addAud.className = 'add-audio-strip';
    addAud.innerHTML = '🎵 <span>Add audio</span>';
    addAud.addEventListener('click', onAddAudioClick);
    els.trackAudio.appendChild(addAud);
  } else {
    store.project.audioTracks.forEach((a) => {
      const start = Number(a.start || 0);
      const dur = Number(a.duration || 4);
      const media = store.mediaMap.get(a.mediaId);
      const isSel = store.selected?.type === 'audio' && store.selected.id === a.id;
      const el = makePill({
        label: a.name || 'Audio',
        cls: `audio${isSel ? ' selected' : ''}`,
        leftPx: start * pxPerSec,
        widthPx: dur * pxPerSec,
        selected: isSel,
        onClick: () => onSelect({ type: 'audio', id: a.id }),
        onLeftTrim: (dx) => {
          a.start = Number(Math.max(0, start + dx).toFixed(2));
          onChange();
        },
        onRightTrim: (dx) => {
          a.duration = Number(Math.max(0.3, dur + dx).toFixed(2));
          onChange();
        },
      });
      if (Array.isArray(media?.waveform)) {
        const wf = document.createElement('div');
        wf.className = 'wave-bars';
        media.waveform.slice(0, 28).forEach((v) => {
          const bar = document.createElement('span');
          bar.style.height = `${Math.round(v * 100)}%`;
          wf.appendChild(bar);
        });
        el.prepend(wf);
      }
      (Array.isArray(a.beats) ? a.beats : []).forEach((bt) => {
        const bd = document.createElement('div');
        bd.className = 'beat-dot';
        bd.style.left = `${bt * pxPerSec}px`;
        el.appendChild(bd);
      });
      els.trackAudio.appendChild(el);
    });
  }

  updatePlayheadPosition(els);

  if (!els.rulerTrack._bound) {
    els.rulerTrack._bound = true;
    let scrubbing = false;
    const seekAt = (e) => {
      const rect = els.timelineCanvas.getBoundingClientRect();
      const x = Math.max(0, e.clientX - rect.left);
      onSeek(x / store.pxPerSec);
    };
    els.rulerTrack.addEventListener('pointerdown', (e) => {
      scrubbing = true;
      els.rulerTrack.setPointerCapture(e.pointerId);
      seekAt(e);
    });
    els.rulerTrack.addEventListener('pointermove', (e) => { if (scrubbing) seekAt(e); });
    const stop = () => { scrubbing = false; };
    els.rulerTrack.addEventListener('pointerup', stop);
    els.rulerTrack.addEventListener('pointercancel', stop);
  }
}

export function updatePlayheadPosition(els) {
  els.playheadLine.style.left = `${store.playhead * store.pxPerSec}px`;
}

function makePill({ label, cls, leftPx, widthPx, selected, onClick, onLeftTrim, onRightTrim }) {
  const el = document.createElement('div');
  el.className = `tl-pill ${cls}`;
  el.style.left = `${Math.max(0, leftPx)}px`;
  el.style.width = `${Math.max(26, widthPx)}px`;
  const sp = document.createElement('span');
  sp.style.whiteSpace = 'nowrap';
  sp.style.overflow = 'hidden';
  sp.style.textOverflow = 'ellipsis';
  sp.textContent = label;
  el.appendChild(sp);
  if (selected) {
    addTrimHandle(el, 'left', onLeftTrim);
    addTrimHandle(el, 'right', onRightTrim);
  }
  el.addEventListener('click', (e) => {
    if (e.target.classList.contains('trim-handle')) return;
    onClick();
  });
  return el;
}

function addTrimHandle(parent, side, onDeltaSec) {
  const handle = document.createElement('div');
  handle.className = `trim-handle ${side}`;
  let startX = 0;
  let moved = false;
  handle.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    startX = e.clientX;
    moved = false;
    snapshotUndo();
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!e.buttons && e.pointerType === 'mouse') return;
    if (Math.abs(e.clientX - startX) < 3 && !moved) return;
    moved = true;
    const dxSec = (e.clientX - startX) / store.pxPerSec;
    startX = e.clientX;
    onDeltaSec(dxSec);
  });
  parent.appendChild(handle);
}
