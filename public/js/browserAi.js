// Direct Browser-side AI & Offline Canvas Video/Audio Fallback (works 100% on GitHub Pages / Static APK)

const LS_KEY = 'cutnova_gemini_api_key';
const LS_BACKEND = 'cutnova_backend_url';

export function getLocalGeminiKey() {
  try { return (localStorage.getItem(LS_KEY) || '').trim(); } catch { return ''; }
}

export function setLocalGeminiKey(val) {
  try { localStorage.setItem(LS_KEY, String(val || '').trim()); } catch {}
}

export function getCustomBackendUrl() {
  try { return (localStorage.getItem(LS_BACKEND) || '').trim().replace(/\/+$/, ''); } catch { return ''; }
}

export function setCustomBackendUrl(val) {
  try { localStorage.setItem(LS_BACKEND, String(val || '').trim().replace(/\/+$/, '')); } catch {}
}

function extractRestContent(data, kind) {
  if (!data) return null;
  const direct = data[`output_${kind}`];
  if (direct) return direct;
  const steps = Array.isArray(data.steps) ? data.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.type !== 'model_output') continue;
    const content = Array.isArray(step.content) ? step.content : [];
    for (let j = content.length - 1; j >= 0; j--) {
      if (content[j]?.type === kind) return content[j];
    }
  }
  return null;
}

function extractRestText(data) {
  if (typeof data?.output_text === 'string') return data.output_text;
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const parts = [];
  for (const s of steps) {
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const c of s.content) {
        if (c.type === 'text' && c.text) parts.push(c.text);
      }
    }
  }
  return parts.join('\n').trim();
}

async function callGeminiInteractions(body) {
  const key = getLocalGeminiKey();
  if (!key) throw new Error('Enter your GEMINI_API_KEY in Settings (⚙️) first.');
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
      'Api-Revision': '2026-05-20',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || data.message || `Gemini API error (${res.status})`);
  }
  return data;
}

export async function browserTestGeminiKey() {
  const data = await callGeminiInteractions({
    model: 'gemini-3.8-flash',
    input: [{ type: 'text', text: 'Reply with exactly OK.' }],
  });
  return { ok: true, model: 'gemini-3.8-flash', reply: extractRestText(data) || 'OK' };
}

export async function browserAiDirector(prompt, language = 'Hinglish', duration = 12, theme = 'neon_cyber') {
  if (getLocalGeminiKey()) {
    try {
      const data = await callGeminiInteractions({
        model: 'gemini-3.8-flash',
        input: [{
          type: 'text',
          text: `You are CutNova AI Director. Return STRICT JSON only (no markdown) for topic "${prompt}" in ${language}, ~${duration}s, style ${theme}: {"title":"short title","hook":"hook","bgmMood":"upbeat","scenes":[{"caption":"short screen caption","voiceover":"spoken line","visualPrompt":"visual","duration":3}]}`,
        }],
      });
      const raw = extractRestText(data);
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) return { ok: true, engine: 'gemini-3.8-flash', plan: JSON.parse(m[0]) };
    } catch {
      // fallback cleanly below
    }
  }
  const words = String(prompt || 'My AI Reel').trim().split(/\s+/).slice(0, 6).join(' ');
  const isHindi = /hindi|hinglish/i.test(language);
  const lines = isHindi
    ? [`${words} — Shocking Truth! 🔥`, `Sabse badi galti mat karna 👀`, `Ye smart trick try karo ⚡`, `Save & Share zaroor karein 🚀`]
    : [`${words} — Watch Till End 🔥`, `Most people miss this 👀`, `Try this smart upgrade ⚡`, `Save & Share with friends 🚀`];
  const per = Math.max(2.5, Number((duration / lines.length).toFixed(1)));
  return {
    ok: true,
    engine: 'browser-local',
    plan: {
      title: words || 'AI Reel',
      hook: lines[0],
      scenes: lines.map((l) => ({ caption: l, voiceover: l, visualPrompt: prompt, duration: per })),
    },
  };
}

export async function browserAiTts(text, voice = 'Kore', style = 'energetic and natural') {
  const data = await callGeminiInteractions({
    model: 'gemini-3.8-flash-tts',
    input: [{
      type: 'user_input',
      content: [{
        type: 'text',
        text,
        annotations: [{ type: 'speech_metadata', style }],
      }],
    }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  });
  const aud = extractRestContent(data, 'audio');
  if (!aud?.data) throw new Error('No audio returned by Gemini TTS');
  const bin = Uint8Array.from(atob(aud.data), (c) => c.charCodeAt(0));
  const blob = new Blob([bin], { type: aud.mime_type || 'audio/wav' });
  const url = URL.createObjectURL(blob);
  return {
    id: `tts_${Date.now().toString(36)}`,
    name: `Voice_${text.slice(0, 16)}.wav`,
    url,
    kind: 'audio',
    duration: Math.max(1.5, Math.round(text.split(/\s+/).length * 0.45)),
    hasAudio: true,
    waveform: Array.from({ length: 36 }, (_, i) => 0.3 + ((i * 29) % 55) / 100),
  };
}

export async function browserAiImage(prompt) {
  const data = await callGeminiInteractions({
    model: 'gemini-3.1-flash-image',
    input: [{ type: 'text', text: prompt }],
  });
  const img = extractRestContent(data, 'image');
  if (!img?.data) throw new Error('No image returned by Gemini Image AI');
  const bin = Uint8Array.from(atob(img.data), (c) => c.charCodeAt(0));
  const blob = new Blob([bin], { type: img.mime_type || 'image/png' });
  const url = URL.createObjectURL(blob);
  return {
    id: `img_${Date.now().toString(36)}`,
    name: `AI_Img_${prompt.slice(0, 14)}.png`,
    url,
    thumbUrl: url,
    kind: 'image',
    duration: 4,
    hasAudio: false,
  };
}

export async function browserAiVideoGemini(prompt, aspectRatio = '9:16', duration = 5) {
  const key = getLocalGeminiKey();
  const data = await callGeminiInteractions({
    model: 'gemini-omni-1.1-flash',
    input: [{ type: 'text', text: prompt }],
    response_format: {
      type: 'video',
      delivery: 'uri',
      aspect_ratio: aspectRatio === '16:9' ? '16:9' : '9:16',
      duration: `${Math.max(3, Math.min(10, Math.round(duration)))}s`,
      resolution: '720p',
    },
  });
  const vid = extractRestContent(data, 'video');
  if (!vid?.uri) throw new Error('No video URI returned by Gemini Omni model');
  const dlRes = await fetch(vid.uri, { headers: { 'x-goog-api-key': key } });
  if (!dlRes.ok) throw new Error(`Failed downloading Gemini video (${dlRes.status})`);
  const blob = await dlRes.blob();
  const url = URL.createObjectURL(blob);
  return {
    id: `omni_${Date.now().toString(36)}`,
    name: `Omni_${prompt.slice(0, 14)}.mp4`,
    url,
    kind: 'video',
    duration,
    hasAudio: true,
  };
}

export async function browserGenerateMotionVideo({ prompt, scenes = [], theme = 'neon_cyber', aspectRatio = '9:16', duration = 6 }) {
  const isWide = aspectRatio === '16:9';
  const w = isWide ? 640 : 360;
  const h = isWide ? 360 : 640;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(24);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

  const sceneTexts = scenes.length ? scenes : [prompt || 'CutNova AI Video'];
  const durMs = Math.max(2000, Math.min(15000, duration * 1000));

  return new Promise((resolve) => {
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      resolve({
        id: `localai_${Date.now().toString(36)}`,
        name: `Motion_${(prompt || 'AI').slice(0, 14)}.webm`,
        url,
        kind: 'video',
        duration,
        width: w,
        height: h,
        hasAudio: false,
      });
    };
    rec.start(150);
    const t0 = performance.now();
    const renderTick = () => {
      const elapsed = performance.now() - t0;
      const prog = Math.min(1, elapsed / durMs);
      const idx = Math.min(sceneTexts.length - 1, Math.floor(prog * sceneTexts.length));
      const t = elapsed / 1000;

      const grad = ctx.createLinearGradient(0, 0, w, h);
      if (theme === 'cartoon_pappu') {
        grad.addColorStop(0, '#197ae0');
        grad.addColorStop(1, '#84d2ff');
      } else if (theme === 'cinema_gold') {
        grad.addColorStop(0, '#140f0c');
        grad.addColorStop(1, '#4a2e12');
      } else {
        grad.addColorStop(0, '#0a0c1c');
        grad.addColorStop(1, '#260c44');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Theme Hero Visuals (Cartoon Pappu character or Glowing Cyber Ring)
      if (theme === 'cartoon_pappu') {
        const cy = h * 0.36 + Math.sin(t * 6) * 5;
        ctx.fillStyle = '#2eb25c';
        ctx.fillRect(0, h * 0.56, w, h * 0.44);
        ctx.fillStyle = '#fe445c';
        ctx.beginPath();
        ctx.roundRect(w / 2 - 34, cy + 24, 68, 72, 16);
        ctx.fill();
        ctx.fillStyle = '#ffd4ae';
        ctx.beginPath();
        ctx.arc(w / 2, cy, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1c1e2a';
        ctx.beginPath();
        ctx.arc(w / 2 - 12, cy - 6, 4, 0, Math.PI * 2);
        ctx.arc(w / 2 + 12, cy - 6, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#b92430';
        const mh = 5 + Math.abs(Math.sin(t * 14)) * 8;
        ctx.fillRect(w / 2 - 10, cy + 12, 20, mh);
      } else {
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.36, 48 + Math.sin(t * 3) * 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Caption box
      const cap = String(sceneTexts[idx]);
      ctx.fillStyle = 'rgba(10,12,20,0.82)';
      ctx.beginPath();
      ctx.roundRect(w * 0.08, h * 0.62, w * 0.84, 86, 14);
      ctx.fill();
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cap.slice(0, 34), w / 2, h * 0.62 + 48);

      ctx.fillStyle = '#00e5ff';
      ctx.fillRect(0, 0, w * prog, 4);

      if (elapsed < durMs) requestAnimationFrame(renderTick);
      else rec.stop();
    };
    requestAnimationFrame(renderTick);
  });
}
