import { getCustomBackendUrl } from './browserAi.js';

const isHttp = location.protocol === 'http:' || location.protocol === 'https:';
export let API_BASE = isHttp && (location.port === '4600' || location.hostname.endsWith('onrender.com')) ? '' : 'http://127.0.0.1:4600';

let serverOnline = false;

export function isServerOnline() {
  return serverOnline;
}

export function resolveAssetUrl(url) {
  if (!url) return '';
  if (/^(https?:|blob:|data:)/i.test(url)) return url;
  if (!url.startsWith('/')) return url;
  return `${API_BASE}${url}`;
}

export async function apiJson(path, opts = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function checkServerHealth() {
  const custom = getCustomBackendUrl();
  const candidates = [];
  if (custom) candidates.push(custom);
  if (isHttp) candidates.push('');
  if (location.protocol !== 'https:') candidates.push('http://127.0.0.1:4600');
  for (const base of new Set(candidates)) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 900);
      const res = await fetch(`${base}/api/health`, { signal: ctrl.signal });
      clearTimeout(tm);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data?.app === 'CutNova AI Studio') {
        API_BASE = base;
        serverOnline = true;
        return data;
      }
    } catch {
      // try next candidate
    }
  }
  serverOnline = false;
  return { ok: false };
}

export async function uploadMediaFile(file, source = 'upload') {
  if (!serverOnline) {
    return registerOfflineFile(file, source);
  }
  const res = await fetch(
    `${API_BASE}/api/media/upload?name=${encodeURIComponent(file.name)}&source=${encodeURIComponent(source)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': file.name },
      body: file,
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.media) {
    throw new Error(data.error || 'Upload failed');
  }
  return data.media;
}

function registerOfflineFile(file, source) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const id = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    if (file.type.startsWith('image/')) {
      const img = new Image();
      img.onload = () =>
        resolve({
          id,
          name: file.name,
          url,
          thumbUrl: url,
          kind: 'image',
          duration: 4,
          width: img.width,
          height: img.height,
          hasAudio: false,
          source,
        });
      img.src = url;
    } else if (file.type.startsWith('audio/')) {
      const aud = document.createElement('audio');
      aud.onloadedmetadata = () =>
        resolve({
          id,
          name: file.name,
          url,
          kind: 'audio',
          duration: Math.max(1, Math.round(aud.duration * 10) / 10),
          hasAudio: true,
          waveform: Array.from({ length: 36 }, (_, i) => 0.25 + ((i * 37) % 60) / 100),
          source,
        });
      aud.src = url;
    } else {
      const vid = document.createElement('video');
      vid.onloadedmetadata = () =>
        resolve({
          id,
          name: file.name,
          url,
          thumbUrl: null,
          kind: 'video',
          duration: Math.max(0.5, Math.round(vid.duration * 10) / 10),
          width: vid.videoWidth || 720,
          height: vid.videoHeight || 1280,
          hasAudio: true,
          source,
        });
      vid.src = url;
    }
  });
}

export async function pollJob(jobId, onUpdate) {
  for (;;) {
    const { job } = await apiJson(`/api/jobs/${encodeURIComponent(jobId)}`);
    if (onUpdate) onUpdate(job);
    if (job.status === 'completed') return job.result;
    if (job.status === 'failed') throw new Error(job.error || 'Job failed');
    await new Promise((r) => setTimeout(r, 900));
  }
}
