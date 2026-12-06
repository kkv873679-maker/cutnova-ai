'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const {
  AI_DIR,
  ALLOWED_XFADES,
  FILTER_PRESETS,
  JOBS_TMP_DIR,
  PUBLIC_DIR,
  getTargetDimensions,
} = require('./config');

function runExec(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 8 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) {
        const tail = (stderr || stdout || err.message || '').toString().slice(-500);
        return reject(new Error(`${cmd} failed: ${tail}`));
      }
      resolve({ stdout: (stdout || '').toString(), stderr: (stderr || '').toString() });
    });
  });
}

function runFfmpeg(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let errBuf = '';
    child.stderr.on('data', (chunk) => {
      errBuf += chunk.toString();
      if (errBuf.length > 4000) errBuf = errBuf.slice(-3000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(`ffmpeg exited ${code}: ${errBuf.slice(-450)}`));
      }
      resolve();
    });
  });
}

function parseFps(rateStr) {
  if (!rateStr || typeof rateStr !== 'string') return 30;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num)) return Math.round((num / den) * 100) / 100;
  }
  const n = Number(rateStr);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

async function probeMedia(filePath) {
  const { stdout } = await runExec('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const data = JSON.parse(stdout || '{}');
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const vStream = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  const aStream = streams.find((s) => s.codec_type === 'audio');
  const formatDur = Number(data.format?.duration || vStream?.duration || aStream?.duration || 0);
  const ext = path.extname(filePath).toLowerCase();
  const imageExts = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']);

  let kind = 'video';
  if (imageExts.has(ext) || (!aStream && vStream && (!formatDur || formatDur < 0.08))) {
    kind = 'image';
  } else if (!vStream && aStream) {
    kind = 'audio';
  }

  return {
    kind,
    duration: kind === 'image' ? 4.0 : Math.max(0.2, Math.round(formatDur * 100) / 100),
    width: vStream ? Number(vStream.width || 0) : 0,
    height: vStream ? Number(vStream.height || 0) : 0,
    fps: vStream ? parseFps(vStream.avg_frame_rate || vStream.r_frame_rate) : 30,
    hasAudio: Boolean(aStream),
  };
}

async function extractThumbnail(filePath, outJpgPath, kind) {
  fs.mkdirSync(path.dirname(outJpgPath), { recursive: true });
  if (kind === 'audio') return null;
  if (kind === 'image') {
    await runFfmpeg([
      '-y',
      '-i',
      filePath,
      '-vf',
      'scale=180:-2',
      '-frames:v',
      '1',
      '-q:v',
      '5',
      outJpgPath,
    ]);
    return outJpgPath;
  }
  await runFfmpeg([
    '-y',
    '-ss',
    '0.2',
    '-i',
    filePath,
    '-vf',
    'scale=180:-2',
    '-frames:v',
    '1',
    '-q:v',
    '5',
    outJpgPath,
  ]).catch(async () => {
    await runFfmpeg([
      '-y',
      '-i',
      filePath,
      '-vf',
      'scale=180:-2',
      '-frames:v',
      '1',
      '-q:v',
      '5',
      outJpgPath,
    ]);
  });
  return outJpgPath;
}

async function extractWaveform(filePath, buckets = 48) {
  return new Promise((resolve) => {
    const child = spawn('ffmpeg', [
      '-v',
      'quiet',
      '-i',
      filePath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '600',
      '-f',
      's16le',
      '-',
    ]);
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.on('error', () => resolve(new Array(buckets).fill(0.2)));
    child.on('close', () => {
      const buf = Buffer.concat(chunks);
      const totalSamples = Math.floor(buf.length / 2);
      if (totalSamples < 4) return resolve(new Array(buckets).fill(0.18));
      const step = Math.max(1, Math.floor(totalSamples / buckets));
      const raw = [];
      let peakMax = 1;
      for (let b = 0; b < buckets; b++) {
        const start = b * step;
        const end = Math.min(totalSamples, start + step);
        let sum = 0;
        for (let i = start; i < end; i++) {
          const val = Math.abs(buf.readInt16LE(i * 2));
          if (val > sum) sum = val;
        }
        if (sum > peakMax) peakMax = sum;
        raw.push(sum);
      }
      resolve(raw.map((v) => Math.max(0.08, Math.min(1, Number((v / peakMax).toFixed(2))))));
    });
  });
}

async function ensureBuiltinSamples(samplesDir) {
  fs.mkdirSync(samplesDir, { recursive: true });
  const specs = [
    {
      id: 'sample_lofi',
      title: 'Chill Lo-Fi Beat',
      file: 'sample_lofi.mp3',
      duration: 16,
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        "aevalsrc='0.14*sin(2*PI*220*t)+0.1*sin(2*PI*277.18*t)+0.08*sin(2*PI*329.63*t)+0.16*sin(2*PI*(55+60*exp(-12*mod(t,0.6)))*t)*exp(-6*mod(t,0.6))':s=44100:d=16",
        '-af',
        'lowpass=f=2400,afade=t=in:d=0.4,afade=t=out:st=15:d=1',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
      ],
    },
    {
      id: 'sample_hype',
      title: 'Upbeat Reel Trap',
      file: 'sample_hype.mp3',
      duration: 16,
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        "aevalsrc='0.28*sin(2*PI*(50+110*exp(-16*mod(t,0.45)))*t)*exp(-9*mod(t,0.45))+0.1*sin(2*PI*330*t*(1+0.01*sin(8*t)))+0.08*sin(2*PI*493.88*t)':s=44100:d=16",
        '-af',
        'afade=t=in:d=0.2,afade=t=out:st=15:d=1',
        '-c:a',
        'libmp3lame',
        '-b:a',
        '128k',
      ],
    },
    {
      id: 'sample_whoosh',
      title: 'SFX Whoosh Transition',
      file: 'sample_whoosh.wav',
      duration: 1.2,
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=d=1.2:c=pink:r=44100:a=0.45',
        '-af',
        'bandpass=f=850:width_type=h:w=700,afade=t=in:d=0.35,afade=t=out:st=0.55:d=0.65',
      ],
    },
    {
      id: 'sample_pop',
      title: 'SFX Caption Pop',
      file: 'sample_pop.wav',
      duration: 0.4,
      args: [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'aevalsrc=0.45*sin(2*PI*(380+520*exp(-24*t))*t)*exp(-14*t):s=44100:d=0.4',
      ],
    },
  ];

  for (const s of specs) {
    const target = path.join(samplesDir, s.file);
    if (!fs.existsSync(target)) {
      await runFfmpeg([...s.args, target]).catch(() => {});
    }
  }
  return specs
    .filter((s) => fs.existsSync(path.join(samplesDir, s.file)))
    .map((s) => ({
      id: s.id,
      name: s.title,
      kind: 'audio',
      duration: s.duration,
      url: `/samples/${s.file}`,
      filePath: path.join(samplesDir, s.file),
      isSample: true,
    }));
}

function buildAtempoChain(speed) {
  const s = Math.max(0.25, Math.min(4.0, Number(speed) || 1));
  const filters = [];
  let rem = s;
  while (rem > 2.0) {
    filters.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    filters.push('atempo=0.5');
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 0.01) {
    filters.push(`atempo=${rem.toFixed(4)}`);
  }
  return filters;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, Number.isFinite(Number(n)) ? Number(n) : lo));
}

async function normalizeClipSegment(clip, mediaInfo, dims, bgMode, segPath) {
  const { width, height } = dims;
  const speed = clamp(clip.speed ?? 1, 0.25, 4);
  const inSec = Math.max(0, Number(clip.inSec || 0));
  const rawDur = Math.max(0.25, Number(clip.duration || (mediaInfo.kind === 'image' ? 4 : 3)));
  const outDur = Math.max(0.25, rawDur / speed);
  const isImage = mediaInfo.kind === 'image';

  const vFilters = [];
  if (bgMode === 'fill') {
    vFilters.push(`scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`);
  } else if (bgMode === 'blur') {
    vFilters.push(
      `split[bg][fg];[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=18:2[b];[fg]scale=${width}:${height}:force_original_aspect_ratio=decrease[f];[b][f]overlay=(W-w)/2:(H-h)/2`
    );
  } else {
    vFilters.push(
      `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0b0d10`
    );
  }

  if (clip.flipH) vFilters.push('hflip');
  const rot = Number(clip.rotate || 0) % 360;
  if (rot === 90) vFilters.push('transpose=1');
  else if (rot === 180) vFilters.push('hflip,vflip');
  else if (rot === 270) vFilters.push('transpose=2');

  const preset = FILTER_PRESETS[clip.filter || 'none'];
  if (preset && preset.ffmpeg) vFilters.push(preset.ffmpeg);

  const br = clamp(clip.brightness ?? 0, -0.5, 0.5);
  const ct = clamp(clip.contrast ?? 1, 0.5, 1.8);
  const sat = clamp(clip.saturation ?? 1, 0, 2);
  if (Math.abs(br) > 0.01 || Math.abs(ct - 1) > 0.01 || Math.abs(sat - 1) > 0.01) {
    vFilters.push(`eq=brightness=${br.toFixed(2)}:contrast=${ct.toFixed(2)}:saturation=${sat.toFixed(2)}`);
  }

  if (!isImage && Math.abs(speed - 1) > 0.01) {
    vFilters.push(`setpts=PTS/${speed.toFixed(4)}`);
  }
  if (!isImage && clip.reverse) {
    vFilters.push('reverse');
  }
  vFilters.push('fps=30,format=yuv420p,setsar=1');

  const args = ['-y'];
  if (isImage) {
    args.push('-loop', '1', '-t', outDur.toFixed(3), '-i', mediaInfo.filePath);
  } else {
    args.push('-ss', inSec.toFixed(3), '-t', rawDur.toFixed(3), '-i', mediaInfo.filePath);
  }

  const vol = clip.muted ? 0 : clamp(clip.volume ?? 1, 0, 2);
  const hasRealAudio = !isImage && mediaInfo.hasAudio && vol > 0.001;
  if (!hasRealAudio) {
    args.push('-f', 'lavfi', '-t', outDur.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }

  const aChain = [];
  if (hasRealAudio) {
    aChain.push('aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo');
    aChain.push(...buildAtempoChain(speed));
    if (clip.reverse) aChain.push('areverse');
    if (Math.abs(vol - 1) > 0.01) aChain.push(`volume=${vol.toFixed(2)}`);
    args.push('-filter_complex', `[0:v]${vFilters.join(',')}[vout];[0:a]${aChain.join(',')}[aout]`);
    args.push('-map', '[vout]', '-map', '[aout]');
  } else {
    args.push('-filter_complex', `[0:v]${vFilters.join(',')}[vout]`);
    args.push('-map', '[vout]', '-map', '1:a');
  }

  args.push(
    '-t',
    outDur.toFixed(3),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '21',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    segPath
  );
  await runFfmpeg(args);
  return { path: segPath, duration: outDur };
}

async function renderProjectToMp4(project, resolveMedia, outPath, onProgress = () => {}) {
  const clips = Array.isArray(project.clips) ? project.clips : [];
  if (clips.length === 0) {
    throw new Error('Timeline has no video or photo clips to export.');
  }

  const dims = getTargetDimensions(project.aspectRatio || '9:16', project.resolution || '720p');
  const bgMode = project.bgMode || 'fit';
  const workDir = path.join(JOBS_TMP_DIR, `render_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  try {
    onProgress(8, 'Preparing clips...');
    const segs = [];
    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const info = resolveMedia(clip.mediaId);
      if (!info || !fs.existsSync(info.filePath)) {
        throw new Error(`Missing media asset for clip ${i + 1}`);
      }
      const segPath = path.join(workDir, `seg_${i}.mp4`);
      const res = await normalizeClipSegment(clip, info, dims, bgMode, segPath);
      segs.push({ ...res, transition: clip.transition || 'cut', transDur: clamp(clip.transDur ?? 0.45, 0.15, 1.2) });
      onProgress(10 + Math.round(((i + 1) / clips.length) * 35), `Processed clip ${i + 1}/${clips.length}`);
    }

    // Stage 2: Join segments with xfade transitions
    onProgress(50, 'Applying transitions...');
    let basePath = segs[0].path;
    let totalDur = segs[0].duration;

    if (segs.length > 1) {
      const hasTransitions = segs.slice(1).some((s) => ALLOWED_XFADES.has(s.transition) && s.transition !== 'cut');
      if (!hasTransitions) {
        const listPath = path.join(workDir, 'concat.txt');
        fs.writeFileSync(
          listPath,
          segs.map((s) => `file '${s.path.replace(/'/g, "'\\''")}'`).join('\n')
        );
        basePath = path.join(workDir, 'joined.mp4');
        await runFfmpeg([
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listPath,
          '-c',
          'copy',
          basePath,
        ]);
        totalDur = segs.reduce((acc, s) => acc + s.duration, 0);
      } else {
        const inputs = [];
        const vChains = [];
        const aChains = [];
        for (let i = 0; i < segs.length; i++) {
          inputs.push('-i', segs[i].path);
        }
        let prevV = '0:v';
        let prevA = '0:a';
        let curTotal = segs[0].duration;
        for (let i = 1; i < segs.length; i++) {
          const s = segs[i];
          const xType = ALLOWED_XFADES.has(s.transition) && s.transition !== 'cut' ? s.transition : 'fade';
          const td = Math.min(s.transDur, Math.max(0.12, Math.min(curTotal, s.duration) * 0.4));
          const offset = Math.max(0.05, curTotal - td);
          const outV = `v${i}`;
          const outA = `a${i}`;
          if (s.transition === 'cut') {
            vChains.push(`[${prevV}][${i}:v]xfade=transition=fade:duration=0.04:offset=${Math.max(0.02, curTotal - 0.04).toFixed(3)}[${outV}]`);
            aChains.push(`[${prevA}][${i}:a]acrossfade=d=0.04[${outA}]`);
            curTotal = curTotal + s.duration - 0.04;
          } else {
            vChains.push(`[${prevV}][${i}:v]xfade=transition=${xType}:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)}[${outV}]`);
            aChains.push(`[${prevA}][${i}:a]acrossfade=d=${td.toFixed(3)}[${outA}]`);
            curTotal = curTotal + s.duration - td;
          }
          prevV = outV;
          prevA = outA;
        }
        totalDur = Math.max(0.3, curTotal);
        basePath = path.join(workDir, 'joined.mp4');
        await runFfmpeg([
          '-y',
          ...inputs,
          '-filter_complex',
          `${vChains.join(';')};${aChains.join(';')}`,
          '-map',
          `[${prevV}]`,
          '-map',
          `[${prevA}]`,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '21',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          basePath,
        ]);
      }
    }

    // Stage 3: Prepare PIP Overlays + Text + Stickers + Extra Audio Tracks
    onProgress(68, 'Rendering captions, stickers & audio...');
    const pipItems = (Array.isArray(project.pips) ? project.pips : []).filter((p) => {
      const m = resolveMedia(p.mediaId);
      return m && fs.existsSync(m.filePath);
    });
    const overlayItems = [
      ...(Array.isArray(project.textLayers) ? project.textLayers : []).map((t) => ({ ...t, kind: 'text' })),
      ...(Array.isArray(project.stickers) ? project.stickers : []).map((s) => {
        let imagePath = null;
        if (s.imageUrl && typeof s.imageUrl === 'string' && s.imageUrl.includes('packs/')) {
          const rel = s.imageUrl.replace(/^\/+/, '');
          const abs = path.resolve(PUBLIC_DIR, rel);
          if (abs.startsWith(PUBLIC_DIR) && fs.existsSync(abs)) imagePath = abs;
        }
        return { ...s, kind: 'sticker', imagePath };
      }),
    ].filter((x) => (x.text || '').trim().length > 0 || x.imagePath);

    const audioItems = (Array.isArray(project.audioTracks) ? project.audioTracks : []).filter((a) => {
      const m = resolveMedia(a.mediaId);
      return m && fs.existsSync(m.filePath);
    });
    const vfx = project.vfx || 'none';

    if (pipItems.length === 0 && overlayItems.length === 0 && audioItems.length === 0 && vfx === 'none') {
      fs.copyFileSync(basePath, outPath);
      onProgress(100, 'Export complete!');
      return { outputPath: outPath, duration: totalDur, ...dims };
    }

    const overlaySpecItems = [];
    for (let i = 0; i < overlayItems.length; i++) {
      overlaySpecItems.push({
        ...overlayItems[i],
        outPath: path.join(workDir, `ov_${i}.png`),
      });
    }
    if (overlaySpecItems.length > 0) {
      const specPath = path.join(workDir, 'overlays.json');
      fs.writeFileSync(
        specPath,
        JSON.stringify({ width: dims.width, height: dims.height, items: overlaySpecItems })
      );
      await runExec('python3', [path.join(AI_DIR, 'render_overlay.py'), specPath]);
    }

    const compInputs = ['-i', basePath];
    const compFilters = [];
    let curV = '0:v';
    let idx = 1;

    // Composite PIP overlays
    for (let i = 0; i < pipItems.length; i++) {
      const pip = pipItems[i];
      const m = resolveMedia(pip.mediaId);
      const start = clamp(pip.start ?? 0, 0, totalDur);
      const dur = clamp(pip.duration ?? 3, 0.2, Math.max(0.2, totalDur - start));
      const end = start + dur;
      const pipW = Math.round(dims.width * clamp(pip.scale ?? 0.36, 0.15, 0.9));
      const px = clamp(pip.x ?? 0.72, 0.05, 0.95);
      const py = clamp(pip.y ?? 0.24, 0.05, 0.95);

      if (m.kind === 'image') {
        compInputs.push('-loop', '1', '-t', end.toFixed(3), '-i', m.filePath);
      } else {
        compInputs.push('-ss', clamp(pip.inSec ?? 0, 0, 600).toFixed(3), '-t', dur.toFixed(3), '-i', m.filePath);
      }
      const pTag = `pip${i}`;
      let pChain = `[${idx}:v]scale=${pipW}:-2,format=rgba`;
      if (pip.chromaGreen) {
        pChain += ',colorkey=0x18a832:0.26:0.12';
      } else if (pip.blend === 'screen' || pip.chromaBlack) {
        pChain += ',colorkey=0x000000:0.18:0.15';
      }
      if (pip.opacity !== undefined && Number(pip.opacity) < 0.99) {
        pChain += `,colorchannelmixer=aa=${clamp(pip.opacity, 0.1, 1).toFixed(2)}`;
      }
      if (m.kind !== 'image' && start > 0.01) {
        pChain += `,setpts=PTS-STARTPTS+${start.toFixed(3)}/TB`;
      }
      compFilters.push(`${pChain}[${pTag}]`);
      const nextV = `vp${i}`;
      const ox = `(${dims.width}*${px.toFixed(3)}-overlay_w/2)`;
      const oy = `(${dims.height}*${py.toFixed(3)}-overlay_h/2)`;
      compFilters.push(
        `[${curV}][${pTag}]overlay=x='${ox}':y='${oy}':enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${nextV}]`
      );
      curV = nextV;
      idx++;
    }

    // Composite PNG Text / Stickers
    for (let i = 0; i < overlaySpecItems.length; i++) {
      const ov = overlaySpecItems[i];
      const start = clamp(ov.start ?? 0, 0, totalDur);
      const end = clamp(ov.end ?? start + 3, start + 0.15, totalDur + 0.5);
      compInputs.push('-loop', '1', '-t', totalDur.toFixed(3), '-i', ov.outPath);
      const nextV = `vt${i}`;
      compFilters.push(
        `[${curV}][${idx}:v]overlay=0:0:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':shortest=1[${nextV}]`
      );
      curV = nextV;
      idx++;
    }

    // Global Visual VFX
    if (vfx === 'letterbox') {
      const barH = Math.round(dims.height * 0.11);
      compFilters.push(`[${curV}]drawbox=x=0:y=0:w=iw:h=${barH}:color=black:t=fill,drawbox=x=0:y=ih-${barH}:w=iw:h=${barH}:color=black:t=fill[vvfx]`);
      curV = 'vvfx';
    } else if (vfx === 'vhs') {
      compFilters.push(`[${curV}]rgbashift=rh=4:bh=-4,vignette=PI/4[vvfx]`);
      curV = 'vvfx';
    } else if (vfx === 'glitch') {
      compFilters.push(`[${curV}]rgbashift=rh=8:bh=-8:enable='lt(mod(t,2.0),0.25)'[vvfx]`);
      curV = 'vvfx';
    } else if (vfx === 'pulse') {
      compFilters.push(`[${curV}]vignette=PI/5[vvfx]`);
      curV = 'vvfx';
    }

    // Mix Audio Tracks
    let outAudioMap = '0:a';
    if (audioItems.length > 0) {
      const mixLabels = ['[0:a]'];
      for (let i = 0; i < audioItems.length; i++) {
        const a = audioItems[i];
        const m = resolveMedia(a.mediaId);
        const start = clamp(a.start ?? 0, 0, totalDur);
        const dur = clamp(a.duration ?? m.duration ?? 5, 0.2, Math.max(0.2, totalDur - start + 0.2));
        const vol = clamp(a.volume ?? 0.85, 0, 2);
        const delayMs = Math.round(start * 1000);
        compInputs.push('-ss', clamp(a.inSec ?? 0, 0, 600).toFixed(3), '-t', dur.toFixed(3), '-i', m.filePath);
        const aLbl = `ax${i}`;
        const fParts = [
          'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo',
          `volume=${vol.toFixed(2)}`,
        ];
        if (dur > 0.6 && a.fadeIn) fParts.push('afade=t=in:d=0.35');
        if (dur > 0.6 && a.fadeOut) fParts.push(`afade=t=out:st=${Math.max(0.1, dur - 0.5).toFixed(2)}:d=0.45`);
        if (delayMs > 0) fParts.push(`adelay=${delayMs}|${delayMs}`);
        compFilters.push(`[${idx}:a]${fParts.join(',')}[${aLbl}]`);
        mixLabels.push(`[${aLbl}]`);
        idx++;
      }
      compFilters.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=2:normalize=0[aout]`
      );
      outAudioMap = '[aout]';
    }

    onProgress(86, 'Encoding final HD MP4...');
    await runFfmpeg([
      '-y',
      ...compInputs,
      '-filter_complex',
      compFilters.join(';'),
      '-map',
      `[${curV}]`,
      '-map',
      outAudioMap,
      '-t',
      totalDur.toFixed(3),
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      outPath,
    ]);

    onProgress(100, 'Export complete!');
    return { outputPath: outPath, duration: totalDur, ...dims };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

module.exports = {
  runExec,
  runFfmpeg,
  probeMedia,
  extractThumbnail,
  extractWaveform,
  ensureBuiltinSamples,
  renderProjectToMp4,
};
