/**
 * Van Linh AuTo v8.0.0 — Smart Anti-Reup Shield v8.0 + 1-Tap Auto-Thumbnail + Multi-Link Batch (Pillar 4)
 */

import { wrapCanvasLines } from './srt.js?v=805';

// ===== 1. SMART ANTI-REUP SHIELD v8.0 =====
export const ANTI_REUP_LEVELS = {
  off: {
    id: 'off',
    label: 'Tắt',
    kenBurnsMin: 1.0,
    kenBurnsMax: 1.0,
    panAmp: 0,
    cutEverySec: 0,
    cutLenSec: 0,
    colorShift: 0,
  },
  light: {
    id: 'light',
    label: '🛡️ Nhẹ (An toàn)',
    kenBurnsMin: 1.00,
    kenBurnsMax: 1.03,
    panAmp: 0.004,
    cutEverySec: 14,
    cutLenSec: 0.10,
    colorShift: 0.012,
  },
  tiktok: {
    id: 'tiktok',
    label: '🎵 TikTok / Reels Chuẩn',
    kenBurnsMin: 1.00,
    kenBurnsMax: 1.05,
    panAmp: 0.007,
    cutEverySec: 8.5,
    cutLenSec: 0.10,
    colorShift: 0.020,
  },
  youtube: {
    id: 'youtube',
    label: '🔥 YouTube Mạnh (Né gắt)',
    kenBurnsMin: 1.01,
    kenBurnsMax: 1.06,
    panAmp: 0.011,
    cutEverySec: 5.5,
    cutLenSec: 0.10,
    colorShift: 0.028,
  },
};

export function getAntiReupSpec(level) {
  return ANTI_REUP_LEVELS[level] || ANTI_REUP_LEVELS.off;
}

/**
 * Compute smooth dynamic Micro Ken Burns zoom + tiny pan offset at timestamp t.
 * Continuously alters visual frame fingerprint without distracting viewers.
 */
export function computeShieldFrameMotion(level, timeSec) {
  const spec = getAntiReupSpec(level);
  if (spec.id === 'off') return { zoomMul: 1.0, panX: 0, panY: 0, colorShift: 0 };
  const t = Math.max(0, Number(timeSec) || 0);
  // Smooth ~9s breathing oscillation between kenBurnsMin and kenBurnsMax
  const wave = 0.5 - 0.5 * Math.cos((t / 9.0) * Math.PI * 2);
  const zoomMul = spec.kenBurnsMin + (spec.kenBurnsMax - spec.kenBurnsMin) * wave;
  const panX = Math.sin(t * 0.55) * spec.panAmp;
  const panY = Math.cos(t * 0.43) * spec.panAmp * 0.7;
  return { zoomMul, panX, panY, colorShift: spec.colorShift };
}

/**
 * Smart 0.1s micro-cuts placed STRICTLY inside silent gaps between cues (NEVER cuts mid-speech!).
 * Falls back gracefully if video has continuous speech with no safe gaps.
 */
export function computeSmartSilentMicroCuts(durationSec, cues = [], level = 'off') {
  const spec = getAntiReupSpec(level);
  const dur = Number(durationSec) || 0;
  if (spec.id === 'off' || spec.cutEverySec <= 0 || dur < 6) return [];

  const sorted = [...(cues || [])]
    .filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.end))
    .sort((a, b) => a.start - b.start);

  // Collect all safe silent gaps (>= 0.34s so we keep >= 0.12s margin on both sides of the 0.10s cut!)
  const safeGaps = [];
  if (sorted.length) {
    if (sorted[0].start > 0.8) {
      safeGaps.push({ start: 0.35, end: sorted[0].start - 0.12 });
    }
    for (let i = 0; i < sorted.length - 1; i++) {
      const gStart = sorted[i].end + 0.12;
      const gEnd = sorted[i + 1].start - 0.12;
      if (gEnd - gStart >= spec.cutLenSec + 0.02) {
        safeGaps.push({ start: gStart, end: gEnd });
      }
    }
    const tailStart = sorted[sorted.length - 1].end + 0.12;
    if (dur - tailStart > 0.6) {
      safeGaps.push({ start: tailStart, end: dur - 0.25 });
    }
  } else {
    // No cues available: place gentle cuts at regular intervals (e.g. silent B-roll)
    for (let t = spec.cutEverySec; t < dur - 1.2; t += spec.cutEverySec) {
      safeGaps.push({ start: t - 0.2, end: t + 0.2 });
    }
  }

  const cuts = [];
  let lastCut = 1.0;
  for (const gap of safeGaps) {
    const mid = (gap.start + gap.end) * 0.5;
    if (mid - lastCut < spec.cutEverySec * 0.82) continue;
    const cStart = Math.max(gap.start, mid - spec.cutLenSec * 0.5);
    const cEnd = Math.min(gap.end, cStart + spec.cutLenSec);
    if (cEnd - cStart >= 0.08) {
      cuts.push({ startSec: Number(cStart.toFixed(3)), endSec: Number(cEnd.toFixed(3)) });
      lastCut = cEnd;
    }
  }
  return cuts;
}

// ===== 2. MULTI-LINK URL EXTRACTOR =====
export function parseMultiVideoLinks(rawText, maxLinks = 15) {
  const text = String(rawText || '');
  const matches = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  const seen = new Set();
  const out = [];
  for (const raw of matches) {
    const clean = raw.replace(/[.,;!?)\]]+$/, '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxLinks) break;
  }
  return out;
}

// ===== 3. 1-TAP AUTO-THUMBNAIL GENERATOR =====
async function seekVideoTo(videoEl, timeSec) {
  const maxT = Number.isFinite(videoEl.duration) && videoEl.duration > 0.08 ? videoEl.duration - 0.05 : Math.max(0, timeSec);
  const target = Math.max(0, Math.min(maxT, timeSec));
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      videoEl.removeEventListener('seeked', finish);
      resolve();
    };
    const timer = setTimeout(finish, 1400);
    videoEl.addEventListener('seeked', finish, { once: true });
    try { videoEl.currentTime = target; } catch { finish(); }
  });
}

function scoreFrameContrast(ctx, w, h) {
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      count++;
    }
    const mean = sum / Math.max(1, count);
    const variance = Math.max(0, sumSq / Math.max(1, count) - mean * mean);
    // Penalize pitch-black or blown-out frames; reward rich contrast!
    const midPenalty = 1 - Math.abs(mean - 122) / 140;
    return Math.sqrt(variance) * Math.max(0.2, midPenalty);
  } catch {
    return 50;
  }
}

/**
 * Scan 5 candidate timestamps from the video and return ranked thumbnail frame canvases.
 */
export async function scanBestThumbnailFrames(videoEl, durationSec, count = 5) {
  const dur = Math.max(0.5, Number(durationSec || videoEl?.duration || 1));
  const origT = videoEl.currentTime || 0;
  const fractions = count === 5 ? [0.12, 0.28, 0.46, 0.66, 0.84] : [0.2, 0.5, 0.8];
  const probe = document.createElement('canvas');
  probe.width = 160;
  probe.height = 90;
  const pCtx = probe.getContext('2d', { willReadFrequently: true });
  const results = [];

  for (const frac of fractions) {
    const t = Math.max(0.1, Math.min(dur - 0.1, dur * frac));
    await seekVideoTo(videoEl, t);
    const vw = videoEl.videoWidth || 720;
    const vh = videoEl.videoHeight || 1280;
    pCtx.drawImage(videoEl, 0, 0, probe.width, probe.height);
    const score = scoreFrameContrast(pCtx, probe.width, probe.height);

    // Capture crisp full-frame snapshot canvas
    const snap = document.createElement('canvas');
    const maxDim = 960;
    const sc = Math.min(1, maxDim / Math.max(vw, vh));
    snap.width = Math.max(160, Math.round(vw * sc));
    snap.height = Math.max(160, Math.round(vh * sc));
    snap.getContext('2d').drawImage(videoEl, 0, 0, snap.width, snap.height);
    results.push({ timeSec: t, score, canvas: snap, dataUrl: snap.toDataURL('image/jpeg', 0.72) });
  }

  // Restore original playhead quietly
  await seekVideoTo(videoEl, origT);
  results.sort((a, b) => b.score - a.score);
  return results;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Render a viral, high-CTR thumbnail onto targetCanvas (supports 9:16 TikTok/Shorts OR 16:9 YouTube).
 */
export function renderViralThumbnailCanvas(targetCanvas, {
  sourceMedia, // HTMLVideoElement or HTMLCanvasElement
  aspect = '9:16', // '9:16' | '16:9'
  title = '',
  episodeBadge = 'TẬP 01',
  style = 'viral_yellow', // 'viral_yellow' | 'crimson_drama' | 'neon_cyber'
  channelName = '',
  logoImg = null,
}) {
  const W = aspect === '16:9' ? 1280 : 1080;
  const H = aspect === '16:9' ? 720 : 1920;
  if (targetCanvas.width !== W || targetCanvas.height !== H) {
    targetCanvas.width = W;
    targetCanvas.height = H;
  }
  const ctx = targetCanvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  // 1. Cover-fit video frame
  const sw = sourceMedia?.videoWidth || sourceMedia?.width || W;
  const sh = sourceMedia?.videoHeight || sourceMedia?.height || H;
  const srcRatio = sw / Math.max(1, sh);
  const dstRatio = W / H;
  let sx = 0, sy = 0, cw = sw, ch = sh;
  if (srcRatio > dstRatio) {
    cw = sh * dstRatio;
    sx = (sw - cw) * 0.5;
  } else {
    ch = sw / dstRatio;
    sy = (sh - ch) * 0.5;
  }
  if (sourceMedia) {
    ctx.drawImage(sourceMedia, sx, sy, cw, ch, 0, 0, W, H);
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Dramatic top & bottom cinematic scrim for high text contrast
  const topScrim = ctx.createLinearGradient(0, 0, 0, H * 0.34);
  topScrim.addColorStop(0, 'rgba(3, 7, 18, 0.82)');
  topScrim.addColorStop(1, 'rgba(3, 7, 18, 0)');
  ctx.fillStyle = topScrim;
  ctx.fillRect(0, 0, W, H * 0.34);

  const botScrim = ctx.createLinearGradient(0, H * 0.45, 0, H);
  botScrim.addColorStop(0, 'rgba(3, 7, 18, 0)');
  botScrim.addColorStop(0.55, 'rgba(3, 7, 18, 0.65)');
  botScrim.addColorStop(1, 'rgba(3, 7, 18, 0.94)');
  ctx.fillStyle = botScrim;
  ctx.fillRect(0, H * 0.45, W, H * 0.55);

  const refMin = Math.min(W, H);
  const pad = Math.round(refMin * 0.055);

  // 3. Border glow frame
  ctx.save();
  const borderGrad = ctx.createLinearGradient(0, 0, W, H);
  if (style === 'crimson_drama') {
    borderGrad.addColorStop(0, '#ef4444');
    borderGrad.addColorStop(1, '#f97316');
  } else if (style === 'neon_cyber') {
    borderGrad.addColorStop(0, '#38bdf8');
    borderGrad.addColorStop(0.5, '#a855f7');
    borderGrad.addColorStop(1, '#ec4899');
  } else {
    borderGrad.addColorStop(0, '#facc15');
    borderGrad.addColorStop(1, '#f59e0b');
  }
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = Math.max(8, Math.round(refMin * 0.013));
  ctx.strokeRect(ctx.lineWidth * 0.5, ctx.lineWidth * 0.5, W - ctx.lineWidth, H - ctx.lineWidth);
  ctx.restore();

  // 4. Episode Badge (top-right pill)
  const badgeTxt = String(episodeBadge || '').trim().toUpperCase();
  if (badgeTxt) {
    ctx.save();
    const bFont = Math.round(refMin * 0.048);
    ctx.font = `900 ${bFont}px "Be Vietnam Pro", system-ui, sans-serif`;
    const bw = ctx.measureText(badgeTxt).width + bFont * 1.4;
    const bh = bFont * 1.75;
    const bx = W - pad - bw;
    const by = pad;
    const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    if (style === 'neon_cyber') {
      bg.addColorStop(0, '#ec4899');
      bg.addColorStop(1, '#6366f1');
    } else {
      bg.addColorStop(0, '#ef4444');
      bg.addColorStop(1, '#b91c1c');
    }
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = bg;
    drawRoundedRect(ctx, bx, by, bw, bh, bh * 0.5);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeTxt, bx + bw * 0.5, by + bh * 0.52);
    ctx.restore();
  }

  // 5. Channel Avatar & Name (top-left pill)
  const hasLogo = Boolean(logoImg && logoImg.complete && (logoImg.naturalWidth || logoImg.width) > 0);
  const chTxt = String(channelName || '').trim();
  if (hasLogo || chTxt) {
    ctx.save();
    const cFont = Math.round(refMin * 0.036);
    const avD = hasLogo ? Math.round(cFont * 1.9) : 0;
    ctx.font = `800 ${cFont}px "Be Vietnam Pro", system-ui, sans-serif`;
    const tw = chTxt ? ctx.measureText(chTxt).width : 0;
    const px = pad;
    const py = pad;
    const pPadX = Math.round(cFont * 0.6);
    const gap = hasLogo && chTxt ? Math.round(cFont * 0.45) : 0;
    const pw = Math.min(W * 0.56, pPadX * 2 + avD + gap + tw);
    const ph = Math.max(avD + 16, cFont * 2.0);
    ctx.fillStyle = 'rgba(9, 13, 28, 0.80)';
    drawRoundedRect(ctx, px, py, pw, ph, ph * 0.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    let curX = px + pPadX;
    const cy = py + ph * 0.5;
    if (hasLogo) {
      const r = avD * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.arc(curX + r, cy, r, 0, Math.PI * 2);
      ctx.clip();
      const iw = logoImg.naturalWidth || logoImg.width;
      const ih = logoImg.naturalHeight || logoImg.height;
      const side = Math.min(iw, ih);
      ctx.drawImage(logoImg, (iw - side) * 0.5, (ih - side) * 0.5, side, side, curX, cy - r, avD, avD);
      ctx.restore();
      curX += avD + gap;
    }
    if (chTxt) {
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(chTxt, curX, cy);
    }
    ctx.restore();
  }

  // 6. Giant Viral Hook Title (lower-third punch)
  const rawTitle = String(title || '').trim() || 'CÁI KẾT KHÔNG NGỜ TỚI!';
  ctx.save();
  const tFont = Math.round(refMin * (aspect === '16:9' ? 0.105 : 0.088));
  ctx.font = `900 ${tFont}px "Be Vietnam Pro Black", "Be Vietnam Pro", system-ui, sans-serif`;
  const tLines = wrapCanvasLines(ctx, rawTitle.toUpperCase(), W - pad * 2.2, 3);
  const tLineH = Math.round(tFont * 1.18);
  const totalTH = tLines.length * tLineH;
  const startY = H - pad * 1.45 - totalTH;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  for (let i = 0; i < tLines.length; i++) {
    const ly = startY + i * tLineH + tLineH * 0.5;
    const isAccentLine = i === 0 || (tLines.length >= 2 && i === tLines.length - 1);
    const fillCol = style === 'crimson_drama'
      ? (isAccentLine ? '#FFE600' : '#FFFFFF')
      : (style === 'neon_cyber'
        ? (isAccentLine ? '#38BDF8' : '#FFFFFF')
        : (isAccentLine ? '#FFE600' : '#FFFFFF'));

    // Hard offset black extrusion shadow
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(10, Math.round(tFont * 0.22));
    ctx.strokeText(tLines[i], W * 0.5 + 5, ly + 7);
    ctx.fillText(tLines[i], W * 0.5 + 5, ly + 7);

    // Main outline + bright fill
    ctx.strokeStyle = '#090D1F';
    ctx.lineWidth = Math.max(9, Math.round(tFont * 0.20));
    ctx.strokeText(tLines[i], W * 0.5, ly);
    ctx.fillStyle = fillCol;
    ctx.fillText(tLines[i], W * 0.5, ly);
  }
  ctx.restore();
}
