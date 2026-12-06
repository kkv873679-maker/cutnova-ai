import { resolveAssetUrl } from './api.js';
import {
  ASPECT_DIMS,
  FILTER_CSS,
  findSelectedItem,
  getTotalDuration,
  getV1Ranges,
  snapshotUndo,
  store,
} from './state.js';

const videoPool = new Map();
const imagePool = new Map();
const audioPool = new Map();

function getVideoEl(media) {
  let el = videoPool.get(media.id);
  if (!el) {
    el = document.createElement('video');
    el.src = resolveAssetUrl(media.url);
    el.crossOrigin = 'anonymous';
    el.playsInline = true;
    el.preload = 'auto';
    videoPool.set(media.id, el);
  }
  return el;
}

function getImageEl(media) {
  let el = imagePool.get(media.id);
  if (!el) {
    el = new Image();
    el.crossOrigin = 'anonymous';
    el.src = resolveAssetUrl(media.url);
    imagePool.set(media.id, el);
  }
  return el;
}

function getAudioEl(trackId, media) {
  let el = audioPool.get(trackId);
  if (!el) {
    el = document.createElement('audio');
    el.src = resolveAssetUrl(media.url);
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    audioPool.set(trackId, el);
  }
  return el;
}

function drawFitted(ctx, src, sw, sh, cw, ch, mode = 'fit') {
  if (!sw || !sh) return;
  if (mode === 'blur') {
    const coverScale = Math.max(cw / sw, ch / sh);
    const bw = sw * coverScale;
    const bh = sh * coverScale;
    ctx.save();
    ctx.filter = 'blur(16px) brightness(0.75)';
    ctx.drawImage(src, (cw - bw) / 2, (ch - bh) / 2, bw, bh);
    ctx.restore();
  }
  const scale = mode === 'fill' ? Math.max(cw / sw, ch / sh) : Math.min(cw / sw, ch / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(src, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
}

function renderClipVisual(ctx, clip, media, cw, ch, bgMode, localTimeSec, playing) {
  if (!media) return;
  const presetFilter = FILTER_CSS[clip.filter || 'none'] || '';
  const br = 1 + Number(clip.brightness || 0);
  const ct = Number(clip.contrast || 1);
  const sat = Number(clip.saturation || 1);
  const adj = `brightness(${br.toFixed(2)}) contrast(${ct.toFixed(2)}) saturate(${sat.toFixed(2)})`;

  ctx.save();
  ctx.filter = [presetFilter, adj].filter(Boolean).join(' ') || 'none';
  ctx.translate(cw / 2, ch / 2);
  if (clip.flipH) ctx.scale(-1, 1);
  if (clip.rotate) ctx.rotate((Number(clip.rotate) * Math.PI) / 180);
  ctx.translate(-cw / 2, -ch / 2);

  if (media.kind === 'image') {
    const img = getImageEl(media);
    if (img.complete && img.naturalWidth > 0) {
      drawFitted(ctx, img, img.naturalWidth, img.naturalHeight, cw, ch, bgMode);
    }
  } else {
    const vid = getVideoEl(media);
    const spd = Math.max(0.25, Number(clip.speed || 1));
    const targetSrcTime = clip.reverse
      ? Math.max(0, clip.inSec + clip.duration - localTimeSec * spd)
      : clip.inSec + localTimeSec * spd;
    vid.playbackRate = spd;
    vid.muted = Boolean(clip.muted);
    vid.volume = Math.max(0, Math.min(1, Number(clip.volume ?? 1)));
    if (Math.abs((vid.currentTime || 0) - targetSrcTime) > (playing ? 0.28 : 0.08)) {
      try {
        vid.currentTime = Math.max(0, targetSrcTime);
      } catch {
        // ignore seek before metadata
      }
    }
    if (playing && !clip.reverse) {
      if (vid.paused) vid.play().catch(() => {});
    } else if (!vid.paused) {
      vid.pause();
    }
    if (vid.readyState >= 2) {
      drawFitted(ctx, vid, vid.videoWidth, vid.videoHeight, cw, ch, bgMode);
    }
  }
  ctx.restore();
}

export function pauseAllMedia() {
  for (const v of videoPool.values()) {
    if (!v.paused) v.pause();
  }
  for (const a of audioPool.values()) {
    if (!a.paused) a.pause();
  }
}

export class Compositor {
  constructor(canvas, onOverlayDrag) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onOverlayDrag = onOverlayDrag;
    this._bindStageDrag();
  }

  _bindStageDrag() {
    let dragging = false;
    const toNorm = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = Math.max(0.06, Math.min(0.94, (e.clientX - rect.left) / rect.width));
      const y = Math.max(0.06, Math.min(0.94, (e.clientY - rect.top) / rect.height));
      return { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      const sel = findSelectedItem();
      if (!sel || !['text', 'sticker', 'pip'].includes(store.selected?.type)) return;
      dragging = true;
      snapshotUndo();
      this.canvas.setPointerCapture(e.pointerId);
      const pos = toNorm(e);
      sel.x = pos.x;
      sel.y = pos.y;
      this.renderFrame();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const sel = findSelectedItem();
      if (!sel) return;
      const pos = toNorm(e);
      sel.x = pos.x;
      sel.y = pos.y;
      this.renderFrame();
    });
    const endDrag = () => {
      if (dragging) {
        dragging = false;
        if (this.onOverlayDrag) this.onOverlayDrag();
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  resizeToAspect() {
    const dim = ASPECT_DIMS[store.project.aspectRatio] || ASPECT_DIMS['9:16'];
    if (this.canvas.width !== dim.w || this.canvas.height !== dim.h) {
      this.canvas.width = dim.w;
      this.canvas.height = dim.h;
    }
  }

  syncAudio() {
    const t = store.playhead;
    const activeTrackIds = new Set();
    for (const track of store.project.audioTracks) {
      const start = Number(track.start || 0);
      const end = start + Number(track.duration || 3);
      if (store.isPlaying && t >= start && t <= end) {
        activeTrackIds.add(track.id);
        const media = store.mediaMap.get(track.mediaId);
        if (!media) continue;
        const el = getAudioEl(track.id, media);
        const target = Number(track.inSec || 0) + (t - start);
        el.volume = Math.max(0, Math.min(1, Number(track.volume ?? 0.85)));
        if (Math.abs((el.currentTime || 0) - target) > 0.28) {
          try {
            el.currentTime = target;
          } catch {
            // ignore before ready
          }
        }
        if (el.paused) el.play().catch(() => {});
      }
    }
    for (const [id, el] of audioPool.entries()) {
      if (!activeTrackIds.has(id) && !el.paused) el.pause();
    }
  }

  renderFrame() {
    this.resizeToAspect();
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const ctx = this.ctx;
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, cw, ch);

    const t = store.playhead;
    const ranges = getV1Ranges();
    const activeRange = ranges.find((r) => t >= r.start && t <= r.end) || ranges[ranges.length - 1];
    const activeMediaIds = new Set();

    if (activeRange) {
      const media = store.mediaMap.get(activeRange.clip.mediaId);
      if (media) activeMediaIds.add(media.id);
      const localT = Math.max(0, t - activeRange.start);
      renderClipVisual(ctx, activeRange.clip, media, cw, ch, store.project.bgMode, localT, store.isPlaying);

      // Subtle transition indicator fade near clip entry
      if (activeRange.index > 0 && activeRange.clip.transition && activeRange.clip.transition !== 'cut') {
        const td = Math.min(0.45, activeRange.dur * 0.4);
        if (localT < td) {
          ctx.fillStyle = `rgba(0,0,0,${(1 - localT / td) * 0.45})`;
          ctx.fillRect(0, 0, cw, ch);
        }
      }
    }

    // Pause inactive V1 videos
    for (const [id, v] of videoPool.entries()) {
      if (!activeMediaIds.has(id) && !store.project.pips.some((p) => p.mediaId === id) && !v.paused) {
        v.pause();
      }
    }

    // PIP Overlays
    for (const pip of store.project.pips) {
      const start = Number(pip.start || 0);
      const end = start + Number(pip.duration || 3);
      if (t < start || t > end) continue;
      const media = store.mediaMap.get(pip.mediaId);
      if (!media) continue;
      const w = cw * Number(pip.scale || 0.36);
      const cx = cw * Number(pip.x ?? 0.72);
      const cy = ch * Number(pip.y ?? 0.25);

      let src = null;
      let sw = 1;
      let sh = 1;
      if (media.kind === 'image') {
        const img = getImageEl(media);
        if (img.complete && img.naturalWidth > 0) {
          src = img;
          sw = img.naturalWidth;
          sh = img.naturalHeight;
        }
      } else {
        const vid = getVideoEl(media);
        const target = Number(pip.inSec || 0) + (t - start);
        if (Math.abs((vid.currentTime || 0) - target) > 0.25) {
          try {
            vid.currentTime = target;
          } catch {}
        }
        if (store.isPlaying && vid.paused) vid.play().catch(() => {});
        else if (!store.isPlaying && !vid.paused) vid.pause();
        if (vid.readyState >= 2) {
          src = vid;
          sw = vid.videoWidth || 1;
          sh = vid.videoHeight || 1;
        }
      }
      if (src) {
        const h = (w * sh) / sw;
        ctx.save();
        ctx.drawImage(src, cx - w / 2, cy - h / 2, w, h);
        if (store.selected?.type === 'pip' && store.selected.id === pip.id) {
          ctx.strokeStyle = '#00e5ff';
          ctx.lineWidth = 2;
          ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
        }
        ctx.restore();
      }
    }

    // Text & Sticker Overlays
    const scaleFactor = cw / 720;
    const drawOverlayText = (item, isSticker) => {
      if (t < Number(item.start || 0) || t > Number(item.end || 0)) return;
      const txt = String(item.text || '').trim();
      if (!txt) return;
      const fs = Math.round(Number(item.fontSize || (isSticker ? 78 : 46)) * scaleFactor * Number(item.scale || 1));
      const cx = cw * Number(item.x ?? 0.5);
      const cy = ch * Number(item.y ?? (isSticker ? 0.35 : 0.78));
      ctx.save();
      ctx.font = `700 ${fs}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = txt.split('\n');
      const lh = fs * 1.18;
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
      const boxW = maxW + fs * 0.7;
      const boxH = lines.length * lh + fs * 0.45;
      const rx = cx - boxW / 2;
      const ry = cy - boxH / 2;

      if (!isSticker) {
        if (item.style === 'box' || item.bgColor) {
          ctx.fillStyle = item.bgColor || 'rgba(0,0,0,0.8)';
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.25);
          ctx.fill();
        } else if (item.style === 'neon') {
          ctx.fillStyle = 'rgba(10,14,24,0.75)';
          ctx.strokeStyle = '#00e5ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.28);
          ctx.fill();
          ctx.stroke();
        } else if (item.style === 'karaoke') {
          ctx.fillStyle = 'rgba(254,44,85,0.88)';
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.22);
          ctx.fill();
        }
      }

      ctx.fillStyle = item.color || (item.style === 'neon' ? '#00f0ff' : '#ffffff');
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(2, fs * 0.1);
      lines.forEach((ln, idx) => {
        const ty = cy - ((lines.length - 1) * lh) / 2 + idx * lh;
        if (!isSticker) ctx.strokeText(ln, cx, ty);
        ctx.fillText(ln, cx, ty);
      });

      const isSel = store.selected?.id === item.id;
      if (isSel) {
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(rx - 4, ry - 4, boxW + 8, boxH + 8);
      }
      ctx.restore();
    };

    for (const tl of store.project.textLayers) drawOverlayText(tl, false);
    for (const sk of store.project.stickers) drawOverlayText(sk, true);

    this.syncAudio();
  }

  async exportOfflineWebm(onProgress) {
    if (typeof this.canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      throw new Error('Offline WebM export not supported in this WebView; run local CutNova server for HD MP4.');
    }
    const tot = getTotalDuration();
    const stream = this.canvas.captureStream(24);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    return new Promise((resolve, reject) => {
      rec.onerror = (e) => reject(e.error || new Error('Recording failed'));
      rec.onstop = () => {
        store.isPlaying = false;
        pauseAllMedia();
        const blob = new Blob(chunks, { type: mime });
        resolve({ url: URL.createObjectURL(blob), name: `${store.project.title || 'cutnova'}.webm`, size: blob.size });
      };
      store.playhead = 0;
      store.isPlaying = true;
      rec.start(200);
      const t0 = performance.now();
      const tick = () => {
        const elapsed = (performance.now() - t0) / 1000;
        store.playhead = Math.min(tot, elapsed);
        this.renderFrame();
        if (onProgress) onProgress(Math.min(99, Math.round((elapsed / tot) * 100)));
        if (elapsed < tot) requestAnimationFrame(tick);
        else rec.stop();
      };
      requestAnimationFrame(tick);
    });
  }
}
