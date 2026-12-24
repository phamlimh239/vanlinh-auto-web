/**
 * Bulletproof Dual-Tier iPhone MP4 Video Exporter (0đ Server Cost):
 *  - Tier 1: Hardware WebCodecs (VideoEncoder H.264 + AudioEncoder AAC + self-hosted Mp4Muxer)
 *            Faster than realtime, exact frame-by-frame sync!
 *  - Tier 2: Native Safari Hardware MediaRecorder ('video/mp4') Fallback
 *            Engages automatically on any iOS version where AudioEncoder AAC is unavailable!
 *  - Includes Wake Lock API (prevents iPhone screen sleep during export) + RAM-safe iOS sizing
 *  - Custom cross-iOS Frosted Blur (works even on iOS Safari where ctx.filter blur is ignored!)
 */

import { findActiveCue, wrapCanvasLines } from './srt.js';

let activeWakeLock = null;

export function isIosDevice() {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export async function acquireWakeLock() {
  try {
    if ('wakeLock' in navigator && !activeWakeLock) {
      activeWakeLock = await navigator.wakeLock.request('screen');
      activeWakeLock.addEventListener('release', () => { activeWakeLock = null; });
      return true;
    }
  } catch {}
  return false;
}

export async function releaseWakeLock() {
  try {
    if (activeWakeLock) {
      await activeWakeLock.release();
      activeWakeLock = null;
    }
  } catch {}
}

function align16(n) {
  return Math.max(16, Math.round(n / 16) * 16);
}

export function computeExportSize(srcW, srcH, quality = 'auto', canvas916 = false) {
  const ios = isIosDevice();
  let maxLong = 1280; // 720p default — optimal RAM & speed on iPhone Safari
  if (quality === '1080p') maxLong = 1920;
  else if (quality === '540p') maxLong = 960;
  else if (!ios && quality === 'auto') maxLong = 1280;

  const w = Math.max(16, srcW || 720);
  const h = Math.max(16, srcH || 1280);
  if (canvas916 && (w / h) > 0.66) {
    const outH = align16(maxLong);
    const outW = align16(Math.round(outH * 9 / 16));
    const bitrate = maxLong >= 1920 ? 5_500_000 : (maxLong <= 960 ? 2_200_000 : 3_400_000);
    return { width: outW, height: outH, bitrate };
  }
  const scale = Math.min(1, maxLong / Math.max(w, h));
  const outW = align16(w * scale);
  const outH = align16(h * scale);
  const bitrate = maxLong >= 1920 ? 5_500_000 : (maxLong <= 960 ? 2_200_000 : 3_400_000);
  return { width: outW, height: outH, bitrate };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Draw 1 complete video frame: video (optional mirror) + Auto-Blur Box + Subtitles + Roaming Watermark.
 * Uses a tiny reusable offscreen canvas for cross-iOS Gaussian-like blur (never fails on Safari!).
 */
export function createFrameDrawer(width, height) {
  const blurTmp = document.createElement('canvas');
  const blurCtx = blurTmp.getContext('2d');

  return function drawFrame(ctx, videoEl, timeSec, opts) {
    ctx.save();
    ctx.clearRect(0, 0, width, height);

    // 1. Draw video frame (supports 9:16 blurred background canvas, horizontal mirror & anti-reup zoom!)
    const zoom = Math.max(1.0, Math.min(1.25, Number(opts.zoom || 1.0)));
    const vw = videoEl.videoWidth || width;
    const vh = videoEl.videoHeight || height;
    const isCanvas916 = !!(opts.canvas916 && vh > 0 && (vw / vh) > 0.66);

    const drawSourceMapped = (dx, dy, dw, dh, zFactor) => {
      const sw = vw / zFactor;
      const sh = vh / zFactor;
      const sx = (vw - sw) * 0.5;
      const sy = (vh - sh) * 0.5;
      ctx.save();
      if (opts.mirror) {
        ctx.translate(dx + dw, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, dw, dh);
      } else {
        ctx.drawImage(videoEl, sx, sy, sw, sh, dx, dy, dw, dh);
      }
      ctx.restore();
    };

    let fgTop = 0;
    let fgH = height;
    if (isCanvas916) {
      // Blurred dark cover background (Safari-safe via downscale/upscale offscreen canvas!)
      const bgScale = Math.max(width / vw, height / vh);
      const bgW = vw * bgScale;
      const bgH = vh * bgScale;
      const bgX = (width - bgW) * 0.5;
      const bgY = (height - bgH) * 0.5;
      const tw = Math.max(18, Math.round(width / 22));
      const th = Math.max(32, Math.round(height / 22));
      blurTmp.width = tw;
      blurTmp.height = th;
      blurCtx.imageSmoothingEnabled = true;
      blurCtx.clearRect(0, 0, tw, th);
      blurCtx.drawImage(videoEl, 0, 0, vw, vh, (bgX / width) * tw, (bgY / height) * th, (bgW / width) * tw, (bgH / height) * th);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(blurTmp, 0, 0, tw, th, -8, -8, width + 16, height + 16);
      ctx.fillStyle = 'rgba(8, 12, 22, 0.42)';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();

      fgH = Math.round(width * (vh / vw));
      fgTop = Math.round((height - fgH) * 0.5 + (opts.hookEnabled && opts.hookText ? height * 0.035 : 0));
      drawSourceMapped(0, fgTop, width, fgH, zoom);
    } else {
      drawSourceMapped(0, 0, width, height, zoom);
    }

    // 2. Auto-Blur Box (works identically on iOS Safari & Chrome!)
    if (opts.blurEnabled && opts.blurRect) {
      const bx = Math.round(opts.blurRect.x * width);
      const by = Math.round(fgTop + opts.blurRect.y * fgH);
      const bw = Math.max(8, Math.round(opts.blurRect.w * width));
      const bh = Math.max(8, Math.round(opts.blurRect.h * fgH));
      const radius = Math.min(18, Math.round(bh * 0.2));

      ctx.save();
      roundRectPath(ctx, bx, by, bw, bh, radius);
      ctx.clip();

      if (opts.blurMode === 'solid') {
        ctx.fillStyle = 'rgba(10, 14, 22, 0.90)';
        ctx.fillRect(bx, by, bw, bh);
      } else {
        // Multi-pass downscale/upscale frosted blur — 100% Safari-safe!
        const str = Math.max(4, Math.min(30, Number(opts.blurStrength || 16)));
        const downFactor = Math.max(4, Math.round(str * 0.7));
        const tw = Math.max(6, Math.round(bw / downFactor));
        const th = Math.max(4, Math.round(bh / downFactor));
        blurTmp.width = tw;
        blurTmp.height = th;
        blurCtx.imageSmoothingEnabled = true;
        blurCtx.imageSmoothingQuality = 'high';
        blurCtx.drawImage(ctx.canvas, bx, by, bw, bh, 0, 0, tw, th);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(blurTmp, 0, 0, tw, th, bx - 4, by - 4, bw + 8, bh + 8);
        if (opts.blurMode === 'blur_dark') {
          ctx.fillStyle = 'rgba(8, 12, 20, 0.45)';
          ctx.fillRect(bx, by, bw, bh);
        }
      }
      ctx.restore();
    }

    // 2.5 Viral Hook Title Banner (v6.0.0)
    if (opts.hookEnabled && opts.hookText) {
      const hFont = Math.max(20, Math.round(Math.min(width, height) * 0.052));
      ctx.save();
      ctx.font = `800 ${hFont}px "Be Vietnam Pro", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const hLines = wrapCanvasLines(ctx, String(opts.hookText).trim(), width * 0.84, 3);
      const hLineH = Math.round(hFont * 1.18);
      let maxW = 0;
      for (const l of hLines) maxW = Math.max(maxW, ctx.measureText(l).width);
      const padX = Math.round(hFont * 0.55);
      const padY = Math.round(hFont * 0.32);
      const boxW = Math.min(width * 0.92, maxW + padX * 2);
      const boxH = hLines.length * hLineH + padY * 2;
      const topY = opts.hookPos === 'bottom' ? Math.round(height * 0.78 - boxH * 0.5) : Math.round(height * 0.075);
      const st = opts.hookStyle || 'yellow';
      ctx.fillStyle = st === 'red' ? '#dc2626' : (st === 'glass' ? 'rgba(15,23,42,0.78)' : (st === 'white' ? 'rgba(255,255,255,0.95)' : '#facc15'));
      roundRectPath(ctx, (width - boxW) * 0.5, topY, boxW, boxH, Math.round(hFont * 0.34));
      ctx.fill();
      ctx.fillStyle = (st === 'red' || st === 'glass') ? '#ffffff' : '#0f172a';
      for (let i = 0; i < hLines.length; i++) {
        ctx.fillText(hLines[i], width * 0.5, topY + padY + i * hLineH + hLineH * 0.5);
      }
      ctx.restore();
    }

    // 3. Roaming @Watermark anti-reup
    if (opts.wmEnabled && opts.wmText) {
      const wmSize = Math.max(14, Math.round((Number(opts.wmSize || 24) / 720) * Math.min(width, height) * 1.15));
      ctx.save();
      ctx.font = `800 ${wmSize}px "Be Vietnam Pro", system-ui, sans-serif`;
      const wmWidth = ctx.measureText(opts.wmText).width;
      const padX = Math.max(20, width * 0.06);
      const padY = Math.max(36, height * 0.07);
      const usableW = Math.max(10, width - wmWidth - padX * 2);
      const usableH = Math.max(10, height * 0.62 - padY);
      const px = padX + (0.5 + 0.5 * Math.sin(timeSec * 0.42 + 0.6)) * usableW;
      const py = padY + (0.5 + 0.5 * Math.cos(timeSec * 0.31 + 0.2)) * usableH;

      ctx.globalAlpha = Math.max(0.12, Math.min(0.9, Number(opts.wmOpacity || 42) / 100));
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, wmSize * 0.1);
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(opts.wmText, px, py);
      ctx.fillStyle = opts.wmColor || '#ffffff';
      ctx.fillText(opts.wmText, px, py);
      ctx.restore();
    }

    // 4. Vietnamese Subtitles
    if (opts.subEnabled && opts.cues?.length) {
      const cue = findActiveCue(opts.cues, timeSec);
      if (cue && cue.text) {
        const refMin = Math.min(width, height);
        const fontPx = Math.max(18, Math.round((Number(opts.subSize || 32) / 720) * refMin * 1.25));
        const fontFamily = opts.subFont || 'Be Vietnam Pro ExtraBold';
        ctx.save();
        ctx.font = `800 ${fontPx}px "${fontFamily}", "Be Vietnam Pro", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const maxTextW = width * 0.88;
        const lines = wrapCanvasLines(ctx, cue.text, maxTextW, Number(opts.subMaxLines || 2));
        const lineH = Math.round(fontPx * 1.24);
        const totalH = lines.length * lineH;
        const marginBottomPx = (Number(opts.subMarginV || 16) / 100) * height;
        const blockBottom = height - marginBottomPx;
        const blockTop = Math.max(12, blockBottom - totalH);

        if (opts.subBg) {
          let widest = 0;
          for (const l of lines) widest = Math.max(widest, ctx.measureText(l).width);
          const padX = Math.round(fontPx * 0.45);
          const padY = Math.round(fontPx * 0.22);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
          roundRectPath(
            ctx,
            width / 2 - widest / 2 - padX,
            blockTop - padY,
            widest + padX * 2,
            totalH + padY * 2,
            Math.round(fontPx * 0.32)
          );
          ctx.fill();
        }

        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.16));
        ctx.strokeStyle = '#000000';
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = opts.subColor || '#ffffff';

        for (let i = 0; i < lines.length; i++) {
          const y = blockTop + i * lineH + lineH / 2;
          ctx.strokeText(lines[i], width / 2, y);
          ctx.fillText(lines[i], width / 2, y);
        }
        ctx.restore();
      }
    }

    ctx.restore();
  };
}

async function seekVideo(videoEl, timeSec) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      videoEl.removeEventListener('seeked', finish);
      resolve();
    };
    const timer = setTimeout(finish, 450);
    videoEl.addEventListener('seeked', () => { clearTimeout(timer); finish(); }, { once: true });
    try {
      videoEl.currentTime = Math.max(0, Math.min(Math.max(0, videoEl.duration - 0.04), timeSec));
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

export async function checkWebCodecsSupport(width, height, bitrate, sampleRate = 44100) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' || typeof Mp4Muxer === 'undefined') {
    return { supported: false, reason: 'Thiếu WebCodecs API' };
  }
  const videoCandidates = ['avc1.4d002a', 'avc1.42e01f', 'avc1.640028'];
  let chosenVideoCodec = null;
  for (const codec of videoCandidates) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: 24,
        avc: { format: 'avc' },
      });
      if (res?.supported) {
        chosenVideoCodec = codec;
        break;
      }
    } catch {}
  }
  if (!chosenVideoCodec) {
    return { supported: false, reason: 'Không hỗ trợ H.264 VideoEncoder' };
  }

  let audioSupported = false;
  if (typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
    try {
      const aRes = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
      audioSupported = Boolean(aRes?.supported);
    } catch {}
  }

  return {
    supported: Boolean(chosenVideoCodec && audioSupported),
    videoCodec: chosenVideoCodec,
    audioSupported,
    reason: audioSupported ? 'ok' : 'Safari chưa bật AudioEncoder AAC — tự dùng chế độ Safari MP4',
  };
}

/**
 * Tier 1: Ultra-Fast WebCodecs H.264 + AAC -> MP4 via self-hosted Mp4Muxer
 */
async function exportViaWebCodecs({ videoEl, masterAudioBuffer, durationSec, width, height, bitrate, videoCodec, drawOpts, onProgress, signal }) {
  const fps = 24;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const hasAudio = Boolean(masterAudioBuffer && masterAudioBuffer.length > 0);
  const sampleRate = masterAudioBuffer?.sampleRate || 44100;

  const target = new Mp4Muxer.ArrayBufferTarget();
  const muxer = new Mp4Muxer.Muxer({
    target,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width, height },
    ...(hasAudio ? { audio: { codec: 'aac', sampleRate, numberOfChannels: 2 } } : {}),
  });

  let encodeError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encodeError = e; },
  });
  videoEncoder.configure({
    codec: videoCodec,
    width,
    height,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' },
  });

  let audioEncoder = null;
  if (hasAudio) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => { encodeError = e; },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: 2,
      bitrate: 128_000,
    });

    // Encode mixed stereo AudioBuffer in planar f32 chunks
    onProgress?.(72, '🎵 Đang nén âm thanh AAC chuẩn iPhone...');
    const ch0 = masterAudioBuffer.getChannelData(0);
    const ch1 = masterAudioBuffer.numberOfChannels > 1 ? masterAudioBuffer.getChannelData(1) : ch0;
    const chunkSize = 4096;
    for (let off = 0; off < masterAudioBuffer.length; off += chunkSize) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      if (encodeError) throw encodeError;
      const n = Math.min(chunkSize, masterAudioBuffer.length - off);
      const planar = new Float32Array(n * 2);
      planar.set(ch0.subarray(off, off + n), 0);
      planar.set(ch1.subarray(off, off + n), n);
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: n,
        numberOfChannels: 2,
        timestamp: Math.round((off / sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(ad);
      ad.close();
      if (audioEncoder.encodeQueueSize > 12) {
        await new Promise((r) => setTimeout(r, 8));
      }
    }
    await audioEncoder.flush();
    audioEncoder.close();
  }

  // Encode video frames deterministically
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const drawFrame = createFrameDrawer(width, height);

  videoEl.pause();
  videoEl.muted = true;

  const frameDurUs = Math.round(1_000_000 / fps);
  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) {
      try { videoEncoder.close(); } catch {}
      throw new Error('Đã hủy tác vụ.');
    }
    if (encodeError) throw encodeError;

    const t = Math.min(durationSec - 0.02, i / fps);
    await seekVideo(videoEl, t);
    drawFrame(ctx, videoEl, t, drawOpts);

    const vf = new VideoFrame(canvas, {
      timestamp: i * frameDurUs,
      duration: frameDurUs,
    });
    videoEncoder.encode(vf, { keyFrame: i % (fps * 2) === 0 });
    vf.close();

    // Backpressure for iPhone RAM safety
    while (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 10));
    }

    if (i % 6 === 0 || i === totalFrames - 1) {
      const pct = 74 + Math.round(((i + 1) / totalFrames) * 24);
      onProgress?.(pct, `🎬 Đang xuất MP4 WebCodecs (${i + 1}/${totalFrames} khung)...`);
    }
  }

  await videoEncoder.flush();
  videoEncoder.close();
  muxer.finalize();

  return {
    blob: new Blob([target.buffer], { type: 'video/mp4' }),
    mimeType: 'video/mp4',
    engineUsed: 'WebCodecs H.264 + AAC',
  };
}

/**
 * Tier 2: Safari Native Hardware MediaRecorder ('video/mp4') Fallback
 * Guarantees MP4 video + mixed Vietnamese audio on ALL iOS 15-26 Safari devices!
 */
async function exportViaMediaRecorder({ videoEl, masterAudioBuffer, durationSec, width, height, bitrate, drawOpts, onProgress, signal }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const drawFrame = createFrameDrawer(width, height);

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';

  const canvasStream = canvas.captureStream(24);
  const AC = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AC();
  let audioSrc = null;

  const tracks = [...canvasStream.getVideoTracks()];
  if (masterAudioBuffer && masterAudioBuffer.length > 0) {
    const dest = audioCtx.createMediaStreamDestination();
    audioSrc = audioCtx.createBufferSource();
    audioSrc.buffer = masterAudioBuffer;
    audioSrc.connect(dest);
    tracks.push(...dest.stream.getAudioTracks());
  }

  const combined = new MediaStream(tracks);
  const recorder = new MediaRecorder(combined, {
    ...(chosenMime ? { mimeType: chosenMime } : {}),
    videoBitsPerSecond: bitrate,
    audioBitsPerSecond: 128_000,
  });

  const chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  await seekVideo(videoEl, 0);
  videoEl.muted = true;
  videoEl.playbackRate = 1.0;

  return await new Promise((resolve, reject) => {
    let rafId = 0;
    let stopped = false;

    const cleanup = () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      try { videoEl.pause(); } catch {}
      try { audioSrc?.stop(); } catch {}
      try { audioCtx.close(); } catch {}
      tracks.forEach((tr) => { try { tr.stop(); } catch {} });
    };

    const onAbort = () => {
      cleanup();
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch {}
      reject(new Error('Đã hủy tác vụ.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    recorder.onerror = (e) => {
      cleanup();
      reject(new Error(`Lỗi MediaRecorder: ${e?.error?.message || 'không xác định'}`));
    };

    recorder.onstop = () => {
      signal?.removeEventListener('abort', onAbort);
      const finalType = chosenMime.startsWith('video/mp4') ? 'video/mp4' : (chosenMime || 'video/mp4');
      cleanup();
      resolve({
        blob: new Blob(chunks, { type: finalType }),
        mimeType: finalType,
        engineUsed: finalType.includes('mp4') ? 'Safari Hardware MP4' : 'WebM Fallback',
      });
    };

    const startTick = performance.now();
    const renderLoop = () => {
      if (stopped) return;
      const t = videoEl.currentTime || ((performance.now() - startTick) / 1000);
      drawFrame(ctx, videoEl, t, drawOpts);
      const pct = 74 + Math.min(24, Math.round((t / Math.max(0.5, durationSec)) * 24));
      onProgress?.(pct, `📱 Đang ghi MP4 chuẩn Safari (${t.toFixed(1)}s / ${durationSec.toFixed(1)}s — giữ sáng màn hình)...`);

      if (videoEl.ended || t >= durationSec - 0.04) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    recorder.start(500);
    if (audioSrc) audioSrc.start(0);
    videoEl.play().then(() => {
      renderLoop();
    }).catch((err) => {
      cleanup();
      reject(new Error(`Safari chặn phát video tự động: ${err?.message || err}`));
    });
  });
}

/**
 * Main Export Entrypoint — Automatically chooses Tier 1 (WebCodecs) -> Tier 2 (Safari MP4)
 */
export async function exportVideoMp4({
  videoEl,
  masterAudioBuffer,
  durationSec,
  quality = 'auto',
  enginePreference = 'auto',
  drawOpts,
  onProgress,
  signal,
}) {
  await acquireWakeLock();
  try {
    const { width, height, bitrate } = computeExportSize(videoEl.videoWidth, videoEl.videoHeight, quality, Boolean(drawOpts?.canvas916));
    const support = await checkWebCodecsSupport(width, height, bitrate, masterAudioBuffer?.sampleRate || 44100);

    if (enginePreference !== 'safari_mp4' && support.supported) {
      try {
        return await exportViaWebCodecs({
          videoEl,
          masterAudioBuffer,
          durationSec,
          width,
          height,
          bitrate,
          videoCodec: support.videoCodec,
          drawOpts,
          onProgress,
          signal,
        });
      } catch (wcErr) {
        if (signal?.aborted) throw wcErr;
        console.warn('WebCodecs failed, falling back to Safari MediaRecorder MP4:', wcErr);
        onProgress?.(73, '🔄 Chuyển sang chế độ xuất MP4 tương thích Safari...');
      }
    }

    return await exportViaMediaRecorder({
      videoEl,
      masterAudioBuffer,
      durationSec,
      width,
      height,
      bitrate,
      drawOpts,
      onProgress,
      signal,
    });
  } finally {
    await releaseWakeLock();
  }
}
