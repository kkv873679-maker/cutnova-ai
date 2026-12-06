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
const stickerImgPool = new Map();

const FONT_CSS_MAP = {
  modern: 'CutNovaModern, sans-serif',
  serif: 'CutNovaSerif, serif',
  script: 'CutNovaScript, cursive',
  mono: 'CutNovaMono, monospace',
  comic: 'CutNovaComic, sans-serif',
  hindi: 'CutNovaHindi, sans-serif',
};

function getStickerImg(url) {
  let img = stickerImgPool.get(url);
  if (!img) {
    img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = resolveAssetUrl(url);
    stickerImgPool.set(url, img);
  }
  return img;
}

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

function computeMotionTransform(clip, localT, clipDur) {
  let scale = 1;
  let dx = 0;
  let dy = 0;
  const p = clipDur > 0 ? Math.max(0, Math.min(1, localT / clipDur)) : 0;
  const anim = clip.animation || 'none';
  if (anim === 'zoom_in') scale = 1 + p * 0.22;
  else if (anim === 'zoom_out') scale = 1.24 - p * 0.22;
  else if (anim === 'ken_burns') { scale = 1.12; dx = (p - 0.5) * 28; dy = (0.5 - p) * 14; }
  else if (anim === 'shake') { dx = Math.sin(localT * 34) * 6; dy = Math.cos(localT * 28) * 4; }
  else if (anim === 'pop_in') { scale = localT < 0.35 ? 0.72 + (localT / 0.35) * 0.32 : 1; }
  else if (anim === 'pulse') { scale = 1 + Math.abs(Math.sin(localT * 6)) * 0.08; }

  const kfs = Array.isArray(clip.keyframes) ? clip.keyframes : [];
  if (kfs.length === 1) {
    scale *= Number(kfs[0].scale || 1);
    dx += Number(kfs[0].x || 0);
    dy += Number(kfs[0].y || 0);
  } else if (kfs.length > 1) {
    let prev = kfs[0];
    let next = kfs[kfs.length - 1];
    for (let i = 0; i < kfs.length - 1; i++) {
      if (localT >= kfs[i].t && localT <= kfs[i + 1].t) {
        prev = kfs[i];
        next = kfs[i + 1];
        break;
      }
    }
    if (localT <= prev.t) {
      scale *= Number(prev.scale || 1); dx += Number(prev.x || 0); dy += Number(prev.y || 0);
    } else if (localT >= next.t || next.t === prev.t) {
      scale *= Number(next.scale || 1); dx += Number(next.x || 0); dy += Number(next.y || 0);
    } else {
      const f = (localT - prev.t) / (next.t - prev.t);
      scale *= Number(prev.scale || 1) + (Number(next.scale || 1) - Number(prev.scale || 1)) * f;
      dx += Number(prev.x || 0) + (Number(next.x || 0) - Number(prev.x || 0)) * f;
      dy += Number(prev.y || 0) + (Number(next.y || 0) - Number(prev.y || 0)) * f;
    }
  }
  return { scale, dx, dy };
}

function renderClipVisual(ctx, clip, media, cw, ch, bgMode, localTimeSec, clipDur, playing) {
  if (!media) return;
  const presetFilter = FILTER_CSS[clip.filter || 'none'] || '';
  const br = 1 + Number(clip.brightness || 0);
  const ct = Number(clip.contrast || 1);
  const sat = Number(clip.saturation || 1);
  const adj = `brightness(${br.toFixed(2)}) contrast(${ct.toFixed(2)}) saturate(${sat.toFixed(2)})`;
  const motion = computeMotionTransform(clip, localTimeSec, clipDur);

  ctx.save();
  ctx.filter = [presetFilter, adj].filter(Boolean).join(' ') || 'none';
  ctx.translate(cw / 2 + motion.dx, ch / 2 + motion.dy);
  ctx.scale(motion.scale * (clip.flipH ? -1 : 1), motion.scale);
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
      renderClipVisual(ctx, activeRange.clip, media, cw, ch, store.project.bgMode, localT, activeRange.dur, store.isPlaying);

      // Smooth crossfade / wipe transition preview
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
        const x0 = cx - w / 2;
        const y0 = cy - h / 2;
        ctx.save();
        ctx.globalAlpha = Math.max(0.1, Math.min(1, Number(pip.opacity ?? 1)));
        if (pip.blend === 'screen') ctx.globalCompositeOperation = 'screen';
        if (pip.mask === 'circle') {
          ctx.beginPath();
          ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2);
          ctx.clip();
        } else if (pip.mask === 'rounded') {
          ctx.beginPath();
          ctx.roundRect(x0, y0, w, h, 18);
          ctx.clip();
        }
        if (pip.chromaGreen) {
          drawChromaKeyed(ctx, src, x0, y0, w, h);
        } else {
          ctx.drawImage(src, x0, y0, w, h);
        }
        ctx.restore();
        if (store.selected?.type === 'pip' && store.selected.id === pip.id) {
          ctx.save();
          ctx.strokeStyle = '#00e5ff';
          ctx.lineWidth = 2;
          ctx.strokeRect(x0, y0, w, h);
          ctx.restore();
        }
      }
    }

    // Text & Graphic/Emoji Sticker Overlays
    const scaleFactor = cw / 720;
    const drawOverlayText = (item, isSticker) => {
      const startT = Number(item.start || 0);
      const endT = Number(item.end || 0);
      if (t < startT || t > endT) return;
      const cx = cw * Number(item.x ?? 0.5);
      const cy = ch * Number(item.y ?? (isSticker ? 0.35 : 0.78));

      if (isSticker && item.imageUrl) {
        const img = getStickerImg(item.imageUrl);
        if (img.complete && img.naturalWidth > 0) {
          const sw = cw * 0.46 * Number(item.scale || 1);
          const sh = sw * (img.naturalHeight / img.naturalWidth);
          ctx.save();
          ctx.drawImage(img, cx - sw / 2, cy - sh / 2, sw, sh);
          if (store.selected?.id === item.id) {
            ctx.strokeStyle = '#00e5ff';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(cx - sw / 2 - 4, cy - sh / 2 - 4, sw + 8, sh + 8);
          }
          ctx.restore();
        }
        return;
      }

      let txt = String(item.text || '').trim();
      if (!txt) return;
      const elapsed = t - startT;
      if (item.animIn === 'typewriter' && elapsed < 1.2) {
        txt = txt.slice(0, Math.max(1, Math.ceil((elapsed / 1.2) * txt.length)));
      }
      let popScale = 1;
      let slideDy = 0;
      let alpha = Math.max(0.1, Math.min(1, Number(item.opacity ?? 1)));
      if (item.animIn === 'pop' && elapsed < 0.25) popScale = 0.65 + (elapsed / 0.25) * 0.35;
      else if (item.animIn === 'slide_up' && elapsed < 0.35) slideDy = (1 - elapsed / 0.35) * 28;
      else if (item.animIn === 'fade' && elapsed < 0.4) alpha *= elapsed / 0.4;

      const fs = Math.round(Number(item.fontSize || (isSticker ? 78 : 46)) * scaleFactor * Number(item.scale || 1) * popScale);
      ctx.save();
      ctx.globalAlpha = alpha;
      const fontStack = FONT_CSS_MAP[item.fontFamily || 'modern'] || 'sans-serif';
      ctx.font = `700 ${fs}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = txt.split('\n');
      const lh = fs * 1.18;
      const maxW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
      const boxW = maxW + fs * 0.7;
      const boxH = lines.length * lh + fs * 0.45;
      const rx = cx - boxW / 2;
      const ry = cy + slideDy - boxH / 2;

      if (!isSticker) {
        if (item.style === 'box' || item.bgColor) {
          ctx.fillStyle = item.bgColor || 'rgba(0,0,0,0.82)';
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.25);
          ctx.fill();
        } else if (item.style === 'neon') {
          ctx.fillStyle = 'rgba(10,14,24,0.78)';
          ctx.strokeStyle = '#00e5ff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.28);
          ctx.fill();
          ctx.stroke();
        } else if (item.style === 'karaoke') {
          ctx.fillStyle = 'rgba(254,44,85,0.9)';
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.22);
          ctx.fill();
        } else if (item.style === 'gold') {
          ctx.fillStyle = 'rgba(28,18,6,0.85)';
          ctx.strokeStyle = '#ffcc33';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(rx, ry, boxW, boxH, fs * 0.25);
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.fillStyle = item.color || (item.style === 'neon' ? '#00f0ff' : item.style === 'gold' ? '#ffd60a' : '#ffffff');
      ctx.strokeStyle = item.strokeColor || '#000000';
      ctx.lineWidth = Math.max(2, fs * 0.1);
      lines.forEach((ln, idx) => {
        const ty = cy + slideDy - ((lines.length - 1) * lh) / 2 + idx * lh;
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

    drawVfxOverlay(ctx, store.project.vfx || 'none', cw, ch, t);
    this.syncAudio();
  }

  captureFrameFile() {
    this.renderFrame();
    return new Promise((resolve) => {
      this.canvas.toBlob((blob) => {
        resolve(new File([blob], `Freeze_${Date.now().toString(36)}.png`, { type: 'image/png' }));
      }, 'image/png');
    });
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

let chromaCanvas = null;
function drawChromaKeyed(ctx, src, dx, dy, dw, dh) {
  const w = Math.max(32, Math.min(240, Math.round(dw)));
  const h = Math.max(32, Math.min(240, Math.round(dh)));
  if (!chromaCanvas) chromaCanvas = document.createElement('canvas');
  chromaCanvas.width = w;
  chromaCanvas.height = h;
  const cctx = chromaCanvas.getContext('2d', { willReadFrequently: true });
  cctx.drawImage(src, 0, 0, w, h);
  const frame = cctx.getImageData(0, 0, w, h);
  const d = frame.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    if (g > 85 && g > r * 1.25 && g > b * 1.25) {
      d[i + 3] = 0;
    }
  }
  cctx.putImageData(frame, 0, 0);
  ctx.drawImage(chromaCanvas, dx, dy, dw, dh);
}

function drawVfxOverlay(ctx, vfx, cw, ch, t) {
  if (!vfx || vfx === 'none') return;
  ctx.save();
  if (vfx === 'letterbox') {
    const bh = Math.round(ch * 0.11);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, cw, bh);
    ctx.fillRect(0, ch - bh, cw, bh);
  } else if (vfx === 'vhs') {
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let y = 0; y < ch; y += 6) ctx.fillRect(0, y, cw, 2);
    ctx.fillStyle = '#fe2c55';
    ctx.beginPath();
    ctx.arc(18, 20, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`REC ${t.toFixed(1)}s`, 30, 24);
  } else if (vfx === 'sparks') {
    for (let i = 0; i < 16; i++) {
      const px = ((Math.sin(t * 1.2 + i * 2.1) * 0.4 + 0.5) * cw) % cw;
      const py = (((i * 67 - t * 90) % ch) + ch) % ch;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,204,70,0.65)' : 'rgba(0,229,255,0.55)';
      ctx.beginPath();
      ctx.arc(px, py, 2 + (i % 4), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (vfx === 'glitch') {
    if ((t % 1.4) < 0.2) {
      ctx.fillStyle = 'rgba(0,229,255,0.22)';
      ctx.fillRect(0, ((t * 420) % ch), cw, 16);
      ctx.fillStyle = 'rgba(254,44,85,0.22)';
      ctx.fillRect(0, ((t * 680 + 40) % ch), cw, 12);
    }
  } else if (vfx === 'pulse') {
    const a = Math.abs(Math.sin(t * 5.2)) * 0.26;
    const grad = ctx.createRadialGradient(cw / 2, ch / 2, cw * 0.2, cw / 2, ch / 2, cw * 0.78);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,229,255,${a.toFixed(2)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
  }
  ctx.restore();
}
