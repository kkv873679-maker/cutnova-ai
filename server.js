'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  AI_DIR,
  ASPECT_RATIOS,
  EXPORTS_DIR,
  FILTER_PRESETS,
  JOBS_TMP_DIR,
  MEDIA_DIR,
  PUBLIC_DIR,
  SAMPLES_DIR,
  THUMBS_DIR,
  getTargetDimensions,
  loadSettings,
  maskApiKey,
  saveSettings,
} = require('./src/config');
const { renderProjectToMp4 } = require('./src/ffmpegRenderer');
const {
  deleteMedia,
  deleteProject,
  getProject,
  initSamples,
  listExports,
  listMedia,
  listProjects,
  registerMediaFile,
  resolveMediaById,
  sanitizeFilename,
  saveProject,
} = require('./src/mediaStore');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

const jobs = new Map();

function createJob(type, label) {
  const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const job = {
    id,
    type,
    label,
    status: 'running',
    progress: 5,
    message: label,
    result: null,
    error: null,
    createdAt: Date.now(),
  };
  jobs.set(id, job);
  if (jobs.size > 40) {
    const oldest = Array.from(jobs.keys()).slice(0, jobs.size - 40);
    for (const k of oldest) jobs.delete(k);
  }
  return job;
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Filename',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        return reject(new Error('Request JSON too large'));
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function readRawUploadToFile(req, destPath, maxBytes = 250 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const out = fs.createWriteStream(destPath);
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        out.destroy();
        fs.rmSync(destPath, { force: true });
        req.destroy();
        return reject(new Error('Upload exceeds 250MB limit'));
      }
      out.write(chunk);
    });
    req.on('end', () => {
      out.end(() => resolve(total));
    });
    req.on('error', (err) => {
      out.destroy();
      fs.rmSync(destPath, { force: true });
      reject(err);
    });
  });
}

function serveStaticFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return false;
  }
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const range = req.headers.range;

  const baseHeaders = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': ext === '.html' || ext === '.js' ? 'no-cache' : 'public, max-age=3600',
  };

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
      if (start <= end && start < stat.size) {
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${stat.size}`,
          'Content-Length': end - start + 1,
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return true;
      }
    }
  }

  res.writeHead(200, { ...baseHeaders, 'Content-Length': stat.size });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function runPythonWorker(scriptName, args, apiKey = '') {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(AI_DIR, scriptName);
    const env = { ...process.env };
    if (apiKey) env.GEMINI_API_KEY = apiKey;

    const child = spawn('python3', [scriptPath, ...args], { env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const lines = stdout.trim().split('\n').filter(Boolean);
      const last = lines[lines.length - 1] || '';
      let parsed = null;
      try {
        parsed = JSON.parse(last);
      } catch {
        parsed = null;
      }
      if (code === 0 && parsed && parsed.ok !== false) {
        return resolve(parsed);
      }
      const errMsg =
        (parsed && parsed.error) ||
        stderr.trim().slice(-400) ||
        stdout.trim().slice(-400) ||
        `Worker exited with code ${code}`;
      reject(new Error(errMsg));
    });
  });
}

function buildOfflineDirectorPlan(prompt, language = 'Hinglish', duration = 12, theme = 'neon_cyber') {
  const clean = String(prompt || 'My Awesome Reel').trim();
  const isHindi = /hindi|hinglish/i.test(language);
  const words = clean.split(/\s+/).filter(Boolean);
  const shortTopic = words.slice(0, 6).join(' ');
  const sceneCount = duration >= 12 ? 4 : 3;
  const perScene = Math.max(2.5, Math.round((duration / sceneCount) * 10) / 10);

  const presets = isHindi
    ? [
        `${shortTopic} — Shocking Truth! 🔥`,
        `Sabse badi galti jo log karte hain 👀`,
        `Ye smart trick try karke dekho ⚡`,
        `Save & Share karo doston ke saath! 🚀`,
      ]
    : [
        `${shortTopic} — Watch Till End 🔥`,
        `Most people miss this detail 👀`,
        `Here is the secret upgrade ⚡`,
        `Follow & Save for more 🚀`,
      ];

  return {
    title: shortTopic || 'AI Reel',
    hook: presets[0],
    bgmMood: theme === 'cartoon_pappu' ? 'comedy' : 'upbeat',
    scenes: presets.slice(0, sceneCount).map((cap, idx) => ({
      caption: cap,
      voiceover: cap.replace(/[^\p{L}\p{N}\s?!.,'-]/gu, ''),
      visualPrompt: `${clean} — dynamic cinematic scene ${idx + 1}`,
      duration: perScene,
    })),
  };
}

function resolveStaticMount(urlPath) {
  const mounts = [
    { prefix: '/media/', dir: MEDIA_DIR },
    { prefix: '/thumbs/', dir: THUMBS_DIR },
    { prefix: '/samples/', dir: SAMPLES_DIR },
    { prefix: '/exports/', dir: EXPORTS_DIR },
  ];
  for (const m of mounts) {
    if (urlPath.startsWith(m.prefix)) {
      const rel = path.basename(decodeURIComponent(urlPath.slice(m.prefix.length)));
      return path.join(m.dir, rel);
    }
  }
  const cleanRel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath.replace(/^\/+/, ''));
  const resolved = path.resolve(PUBLIC_DIR, cleanRel);
  if (!resolved.startsWith(PUBLIC_DIR)) return null;
  return resolved;
}

async function handleApi(req, res, pathname, urlObj) {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 204, {});
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    const settings = loadSettings();
    return sendJson(res, 200, {
      ok: true,
      app: 'CutNova AI Studio',
      version: '1.0.0',
      hasGeminiKey: Boolean(settings.geminiApiKey),
      aspectRatios: ASPECT_RATIOS,
      filters: Object.entries(FILTER_PRESETS).map(([id, v]) => ({ id, label: v.label })),
    });
  }

  if (pathname === '/api/settings' && req.method === 'GET') {
    const s = loadSettings();
    return sendJson(res, 200, {
      hasGeminiKey: Boolean(s.geminiApiKey),
      maskedKey: maskApiKey(s.geminiApiKey),
      defaultAspect: s.defaultAspect,
      defaultResolution: s.defaultResolution,
    });
  }

  if (pathname === '/api/settings' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const saved = saveSettings(body);
    return sendJson(res, 200, {
      ok: true,
      hasGeminiKey: Boolean(saved.geminiApiKey),
      maskedKey: maskApiKey(saved.geminiApiKey),
      defaultAspect: saved.defaultAspect,
      defaultResolution: saved.defaultResolution,
    });
  }

  if (pathname === '/api/settings/test' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const s = loadSettings();
    const key = (body.geminiApiKey || s.geminiApiKey || '').trim();
    if (!key) {
      return sendJson(res, 400, { ok: false, error: 'Please enter a GEMINI_API_KEY first.' });
    }
    try {
      const out = await runPythonWorker('ai_studio.py', ['test-key'], key);
      return sendJson(res, 200, { ok: true, ...out });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === '/api/media' && req.method === 'GET') {
    return sendJson(res, 200, { items: listMedia() });
  }

  if (pathname === '/api/media/upload' && req.method === 'POST') {
    const rawName = urlObj.searchParams.get('name') || req.headers['x-filename'] || `clip_${Date.now()}.mp4`;
    const safeName = sanitizeFilename(rawName, '.mp4');
    const tmpFile = path.join(JOBS_TMP_DIR, `up_${Date.now()}_${safeName}`);
    await readRawUploadToFile(req, tmpFile);
    try {
      const record = await registerMediaFile(tmpFile, rawName, urlObj.searchParams.get('source') || 'upload');
      return sendJson(res, 201, { ok: true, media: record });
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  if (pathname.startsWith('/api/media/') && req.method === 'DELETE') {
    const id = pathname.slice('/api/media/'.length);
    const ok = deleteMedia(id);
    return sendJson(res, ok ? 200 : 404, { ok });
  }

  if (pathname === '/api/projects' && req.method === 'GET') {
    return sendJson(res, 200, { projects: listProjects() });
  }

  if (pathname === '/api/projects' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const saved = saveProject(body);
    return sendJson(res, 200, { ok: true, project: saved });
  }

  if (pathname.startsWith('/api/projects/') && req.method === 'GET') {
    const id = pathname.slice('/api/projects/'.length);
    const proj = getProject(id);
    if (!proj) return sendJson(res, 404, { error: 'Project not found' });
    return sendJson(res, 200, { project: proj });
  }

  if (pathname.startsWith('/api/projects/') && req.method === 'DELETE') {
    const id = pathname.slice('/api/projects/'.length);
    return sendJson(res, 200, { ok: deleteProject(id) });
  }

  if (pathname === '/api/exports' && req.method === 'GET') {
    return sendJson(res, 200, { exports: listExports() });
  }

  if (pathname.startsWith('/api/jobs/') && req.method === 'GET') {
    const id = pathname.slice('/api/jobs/'.length);
    const job = jobs.get(id);
    if (!job) return sendJson(res, 404, { error: 'Job not found' });
    return sendJson(res, 200, { job });
  }

  if (pathname === '/api/export' && req.method === 'POST') {
    const body = await readJsonBody(req, 8 * 1024 * 1024);
    const project = body.project || body;
    const job = createJob('export', 'Rendering HD MP4...');
    const slug = sanitizeFilename(project.title || 'cutnova_reel', '').replace(/\.[^.]+$/, '') || 'cutnova_reel';
    const outName = `${slug}_${Date.now().toString(36)}.mp4`;
    const outPath = path.join(EXPORTS_DIR, outName);

    renderProjectToMp4(project, resolveMediaById, outPath, (pct, msg) => {
      job.progress = pct;
      job.message = msg;
    })
      .then((info) => {
        const st = fs.statSync(outPath);
        job.status = 'completed';
        job.progress = 100;
        job.message = 'Export ready!';
        job.result = {
          name: outName,
          url: `/exports/${outName}`,
          size: st.size,
          duration: info.duration,
          width: info.width,
          height: info.height,
        };
      })
      .catch((err) => {
        job.status = 'failed';
        job.error = err.message;
        job.message = err.message;
      });

    return sendJson(res, 202, { ok: true, jobId: job.id });
  }

  if (pathname === '/api/ai/director' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const settings = loadSettings();
    const prompt = String(body.prompt || '').trim();
    const language = body.language || 'Hinglish';
    const duration = Math.max(4, Math.min(30, Number(body.duration || 12)));
    const theme = body.theme || 'neon_cyber';
    const engine = body.engine || (settings.geminiApiKey ? 'gemini' : 'local');

    if (!prompt) return sendJson(res, 400, { error: 'Prompt is required' });

    if (engine === 'gemini' && settings.geminiApiKey) {
      try {
        const resPlan = await runPythonWorker(
          'ai_studio.py',
          ['director', '--prompt', prompt, '--language', language, '--duration', String(duration), '--theme', theme],
          settings.geminiApiKey
        );
        return sendJson(res, 200, { ok: true, engine: 'gemini-3.8-flash', ...resPlan });
      } catch (err) {
        const fallback = buildOfflineDirectorPlan(prompt, language, duration, theme);
        return sendJson(res, 200, {
          ok: true,
          engine: 'local-fallback',
          warning: err.message,
          plan: fallback,
        });
      }
    }
    return sendJson(res, 200, {
      ok: true,
      engine: 'local',
      plan: buildOfflineDirectorPlan(prompt, language, duration, theme),
    });
  }

  if (pathname === '/api/ai/video' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const settings = loadSettings();
    const prompt = String(body.prompt || 'Cinematic AI reel').trim();
    const aspectRatio = body.aspectRatio || '9:16';
    const resolution = body.resolution || '720p';
    const duration = Math.max(3, Math.min(20, Number(body.duration || 6)));
    const engine = body.engine === 'gemini' ? 'gemini' : 'local';
    const theme = body.theme || 'neon_cyber';
    const scenes = Array.isArray(body.scenes) ? body.scenes : [];

    if (engine === 'gemini' && !settings.geminiApiKey) {
      return sendJson(res, 400, {
        error: 'Gemini Omni API requires your GEMINI_API_KEY in AI Settings (or switch engine to Local Motion AI for free offline generation).',
      });
    }

    const job = createJob(
      'ai_video',
      engine === 'gemini' ? 'Generating with Gemini Omni 1.1 Flash...' : 'Generating Local Motion AI video...'
    );
    const outFile = path.join(JOBS_TMP_DIR, `ai_${Date.now().toString(36)}.mp4`);

    (async () => {
      try {
        if (engine === 'gemini') {
          job.progress = 18;
          const workerArgs = [
            'generate-video',
            '--prompt',
            prompt,
            '--aspect-ratio',
            aspectRatio === '16:9' ? '16:9' : '9:16',
            '--duration',
            String(Math.max(3, Math.min(10, Math.round(duration)))),
            '--resolution',
            resolution,
            '--output',
            outFile,
          ];
          const ff = resolveMediaById(body.firstFrameMediaId);
          if (ff) workerArgs.push('--first-frame', ff.filePath);
          const lf = resolveMediaById(body.lastFrameMediaId);
          if (lf) workerArgs.push('--last-frame', lf.filePath);
          const editM = resolveMediaById(body.editMediaId);
          if (editM) workerArgs.push('--edit-video', editM.filePath);
          const extM = resolveMediaById(body.extendMediaId);
          if (extM) workerArgs.push('--extend-video', extM.filePath);
          if (body.stripAudio) workerArgs.push('--strip-audio');

          await runPythonWorker('ai_studio.py', workerArgs, settings.geminiApiKey);
        } else {
          job.progress = 28;
          const dims = getTargetDimensions(aspectRatio, '720p');
          await runPythonWorker('local_motion_ai.py', [
            '--prompt',
            prompt,
            '--scenes-json',
            JSON.stringify(scenes),
            '--theme',
            theme,
            '--width',
            String(dims.width),
            '--height',
            String(dims.height),
            '--duration',
            String(duration),
            '--output',
            outFile,
          ]);
        }

        job.progress = 85;
        job.message = 'Indexing AI video for timeline...';
        const media = await registerMediaFile(
          outFile,
          `AI_${prompt.slice(0, 22).replace(/[^a-zA-Z0-9]+/g, '_')}.mp4`,
          engine === 'gemini' ? 'gemini-omni' : 'local-ai'
        );
        job.status = 'completed';
        job.progress = 100;
        job.message = 'AI Video ready!';
        job.result = { media };
      } catch (err) {
        job.status = 'failed';
        job.error = err.message;
        job.message = err.message;
      } finally {
        fs.rmSync(outFile, { force: true });
      }
    })();

    return sendJson(res, 202, { ok: true, jobId: job.id });
  }

  if (pathname === '/api/ai/image' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const settings = loadSettings();
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return sendJson(res, 400, { error: 'Prompt required' });
    if (!settings.geminiApiKey) {
      return sendJson(res, 400, { error: 'Add GEMINI_API_KEY in AI Settings to use Gemini Image AI.' });
    }
    const outFile = path.join(JOBS_TMP_DIR, `img_${Date.now().toString(36)}.png`);
    try {
      await runPythonWorker('ai_studio.py', ['generate-image', '--prompt', prompt, '--output', outFile], settings.geminiApiKey);
      const media = await registerMediaFile(outFile, `AI_Img_${Date.now().toString(36)}.png`, 'gemini-image');
      return sendJson(res, 200, { ok: true, media });
    } finally {
      fs.rmSync(outFile, { force: true });
    }
  }

  if (pathname === '/api/ai/tts' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const settings = loadSettings();
    const text = String(body.text || '').trim();
    if (!text) return sendJson(res, 400, { error: 'Voiceover text required' });
    if (!settings.geminiApiKey) {
      return sendJson(res, 400, { error: 'Add GEMINI_API_KEY in AI Settings to use Gemini Natural Voiceover TTS.' });
    }
    const outFile = path.join(JOBS_TMP_DIR, `tts_${Date.now().toString(36)}.wav`);
    try {
      await runPythonWorker(
        'ai_studio.py',
        [
          'tts',
          '--text',
          text,
          '--voice',
          String(body.voice || 'Kore'),
          '--style',
          String(body.style || 'expressive and engaging'),
          '--output',
          outFile,
        ],
        settings.geminiApiKey
      );
      const media = await registerMediaFile(outFile, `Voice_${text.slice(0, 18).replace(/[^a-zA-Z0-9]+/g, '_')}.wav`, 'gemini-tts');
      return sendJson(res, 200, { ok: true, media });
    } finally {
      fs.rmSync(outFile, { force: true });
    }
  }

  if (pathname === '/api/ai/captions' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const settings = loadSettings();
    const media = resolveMediaById(body.mediaId);
    if (media && settings.geminiApiKey && media.hasAudio) {
      try {
        const resCap = await runPythonWorker('ai_studio.py', ['transcribe', '--source', media.filePath], settings.geminiApiKey);
        return sendJson(res, 200, { ok: true, captions: resCap.captions || [], engine: 'gemini-3.8-flash' });
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }
    const scriptText = String(body.text || '').trim();
    if (!scriptText) {
      return sendJson(res, 400, { error: 'Provide dialogue text OR add GEMINI_API_KEY to auto-transcribe video audio.' });
    }
    const words = scriptText.split(/\s+/).filter(Boolean);
    const chunkSize = 4;
    const totalDur = Math.max(3, Number(body.duration || words.length * 0.48));
    const chunks = [];
    for (let i = 0; i < words.length; i += chunkSize) {
      chunks.push(words.slice(i, i + chunkSize).join(' '));
    }
    const step = totalDur / Math.max(1, chunks.length);
    const captions = chunks.map((txt, i) => ({
      start: Number((i * step).toFixed(2)),
      end: Number(((i + 1) * step).toFixed(2)),
      text: txt,
    }));
    return sendJson(res, 200, { ok: true, captions, engine: 'smart-splitter' });
  }

  return sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
}

function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const pathname = urlObj.pathname;

      if (pathname.startsWith('/api/')) {
        await handleApi(req, res, pathname, urlObj);
        return;
      }

      const targetPath = resolveStaticMount(pathname);
      if (targetPath && serveStaticFile(req, res, targetPath)) {
        return;
      }

      const fallbackIndex = path.join(PUBLIC_DIR, 'index.html');
      if (serveStaticFile(req, res, fallbackIndex)) {
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  });
}

async function startServer(port = Number(process.env.PORT || 4600)) {
  await initSamples();
  const server = createServer();
  return new Promise((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      console.log(`CutNova AI Studio running at http://127.0.0.1:${server.address().port}`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start CutNova:', err);
    process.exit(1);
  });
}

module.exports = { createServer, startServer };
