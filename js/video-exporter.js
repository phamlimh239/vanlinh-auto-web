/**
 * Bulletproof Dual-Tier iPhone MP4 Video Exporter (0đ Server Cost):
 *  - Tier 1: Hardware WebCodecs (VideoEncoder H.264 + AudioEncoder AAC + self-hosted Mp4Muxer)
 *            Faster than realtime, exact frame-by-frame sync!
 *  - Tier 2: Native Safari Hardware MediaRecorder ('video/mp4') Fallback
 *            Engages automatically on any iOS version where AudioEncoder AAC is unavailable!
 *  - Includes Wake Lock API (prevents iPhone screen sleep during export) + RAM-safe iOS sizing
 *  - Custom cross-iOS Frosted Blur (works even on iOS Safari where ctx.filter blur is ignored!)
 */

import { findActiveCue, wrapCanvasLines, stripSpeakerTag } from './srt.js?v=805';
import { encodeAudioBufferToAac, remuxMp4VideoWithAacAudio, parseMp4H264IndexFromBlob } from './aac-mux-helper.js?v=805';
import { decodeMediaAudio, computeKeptIntervals, mapOutTimeToSrcTime, sliceAudioBufferByIntervals } from './audio-engine.js?v=805';
import { getViralTemplate, tokenizeViralText, computeViralWordTiming, renderViralSubtitleBand, finalSanitizeSubtitle } from './viral-subtitles.js?v=805';
import { computeShieldFrameMotion } from './v8-pro-tools.js?v=805';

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

export function computeExportSize(srcW, srcH, quality = 'auto', canvas916 = false, durationSec = 0) {
  const ios = isIosDevice();
  let maxLong = 1280; // 720p default — optimal RAM & speed on iPhone Safari
  if (quality === '1440p' && !ios) maxLong = 2560;
  else if (quality === '1080p') maxLong = 1920;
  else if (quality === '540p') maxLong = 960;
  else if (!ios && quality === 'auto') maxLong = 1280;

  // On iOS Safari, gently tighten 720p bitrate for >4m renders to keep MP4 RAM lean (PC untouched!)
  const longIos720 = ios && durationSec > 240 && maxLong === 1280;
  const bitrate = maxLong >= 2560
    ? 10_000_000
    : (maxLong >= 1920 ? (ios ? 5_500_000 : 6_500_000) : (maxLong <= 960 ? 2_200_000 : (longIos720 ? 2_400_000 : 3_400_000)));

  const w = Math.max(16, srcW || 720);
  const h = Math.max(16, srcH || 1280);
  if (canvas916 && (w / h) > 0.66) {
    const outH = align16(maxLong);
    const outW = align16(Math.round(outH * 9 / 16));
    return { width: outW, height: outH, bitrate };
  }
  const scale = Math.min(1, maxLong / Math.max(w, h));
  const outW = align16(w * scale);
  const outH = align16(h * scale);
  return { width: outW, height: outH, bitrate };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function hasValidImage(img) {
  return Boolean(img && img.complete && (img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0);
}

function drawSparkleStar(ctx, x, y, r, color = '#ffffff') {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = Math.max(4, r * 1.4);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * 0.28;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCroppedAvatarCircle(ctx, img, cx, cy, r) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const side = Math.min(iw, ih);
  const sx = (iw - side) * 0.5;
  const sy = (ih - side) * 0.5;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

function drawCroppedAvatarRect(ctx, img, x, y, w, h, rad) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const srcRatio = iw / Math.max(1, ih);
  const dstRatio = w / Math.max(1, h);
  let sx = 0, sy = 0, sw = iw, sh = ih;
  if (srcRatio > dstRatio) {
    sw = ih * dstRatio;
    sx = (iw - sw) * 0.5;
  } else {
    sh = iw / dstRatio;
    sy = (ih - sh) * 0.5;
  }
  ctx.save();
  roundRectPath(ctx, x, y, w, h, rad);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function getRingSpec(ringStyle) {
  if (ringStyle === 'none') return null;
  if (ringStyle === 'gold') {
    return {
      stops: ['#fef08a', '#f59e0b', '#fde047', '#b45309'],
      glow: 'rgba(245, 158, 11, 0.82)',
      textStroke: '#291504',
      pillBorder: 'rgba(251, 191, 36, 0.78)',
      sparkle: true,
    };
  }
  if (ringStyle === 'cyan') {
    return {
      stops: ['#67e8f9', '#06b6d4', '#38bdf8', '#6366f1'],
      glow: 'rgba(56, 189, 248, 0.85)',
      textStroke: '#072235',
      pillBorder: 'rgba(56, 189, 248, 0.78)',
      sparkle: false,
    };
  }
  if (ringStyle === 'white') {
    return {
      stops: ['#ffffff', '#e2e8f0', '#ffffff'],
      glow: 'rgba(255, 255, 255, 0.72)',
      textStroke: '#0f172a',
      pillBorder: 'rgba(255, 255, 255, 0.72)',
      sparkle: false,
    };
  }
  // Default: pink neon
  return {
    stops: ['#ff2e93', '#ff77c8', '#f472b6', '#c026d3'],
    glow: 'rgba(255, 46, 147, 0.88)',
    textStroke: '#3b0726',
    pillBorder: 'rgba(244, 114, 182, 0.82)',
    sparkle: true,
  };
}

function makeLinearGrad(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  const last = Math.max(1, stops.length - 1);
  stops.forEach((col, i) => g.addColorStop(i / last, col));
  return g;
}

function fitTextEllipsis(ctx, text, maxW) {
  const s = String(text || '').trim();
  if (!s) return '';
  if (ctx.measureText(s).width <= maxW) return s;
  let out = s;
  while (out.length > 2 && ctx.measureText(out + '…').width > maxW) {
    out = out.slice(0, -1).trimEnd();
  }
  return out + '…';
}

function drawVideoFrame(ctx, canvasW, canvasH, rect, isCanvas916, frame, logoImg, fallbackName) {
  const clearance = { top: 0, bottom: 0 };
  if (!frame?.enabled) return clearance;

  const refMin = Math.min(canvasW, canvasH);
  const style = frame.style || 'neon';
  const thick = Math.max(2, Math.round((Number(frame.thickness ?? 5) / 720) * refMin * 1.35));
  const radius = Math.max(0, Math.round((Number(frame.radius ?? 16) / 720) * refMin * 1.35));
  const { x, y, w, h } = rect;

  ctx.save();
  if (style === 'neon') {
    const grad = makeLinearGrad(ctx, x, y, x + w, y + h, ['#ff2e93', '#a855f7', '#38bdf8']);
    ctx.shadowColor = 'rgba(236, 72, 153, 0.78)';
    ctx.shadowBlur = Math.max(10, Math.round(thick * 3.2));
    ctx.strokeStyle = grad;
    ctx.lineWidth = thick;
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    // Crisp inner neon specular highlight
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = Math.max(1, thick * 0.25);
    const ins = thick * 0.45;
    roundRectPath(ctx, x + ins, y + ins, Math.max(8, w - ins * 2), Math.max(8, h - ins * 2), Math.max(0, radius - ins));
    ctx.stroke();
  } else if (style === 'gold') {
    const grad = makeLinearGrad(ctx, x, y, x + w, y + h, ['#fef08a', '#f59e0b', '#b45309', '#fde047', '#d97706']);
    ctx.shadowColor = 'rgba(245, 158, 11, 0.58)';
    ctx.shadowBlur = Math.max(8, Math.round(thick * 2.4));
    ctx.strokeStyle = grad;
    ctx.lineWidth = thick;
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    // Metallic double inner hairline
    ctx.shadowBlur = 0;
    const gap = Math.max(4, Math.round(thick * 1.25));
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
    ctx.lineWidth = Math.max(1.2, thick * 0.3);
    roundRectPath(ctx, x + gap, y + gap, Math.max(8, w - gap * 2), Math.max(8, h - gap * 2), Math.max(0, radius - gap));
    ctx.stroke();
  } else if (style === 'glass') {
    // Soft translucent frosted rim
    ctx.shadowColor = 'rgba(186, 230, 253, 0.42)';
    ctx.shadowBlur = Math.max(8, Math.round(thick * 2.2));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(3, Math.round(thick * 1.45));
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    // Specular liquid glass edge
    ctx.shadowBlur = 0;
    const glassGrad = makeLinearGrad(ctx, x, y, x + w, y + h, ['rgba(255,255,255,0.92)', 'rgba(186,230,253,0.45)', 'rgba(255,255,255,0.82)']);
    ctx.strokeStyle = glassGrad;
    ctx.lineWidth = Math.max(1.5, thick * 0.45);
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();
  } else if (style === 'cinema') {
    // Deep matte cinema bezel + outer gunmetal + inner subtle hairline
    ctx.strokeStyle = 'rgba(8, 12, 22, 0.94)';
    ctx.lineWidth = Math.max(4, Math.round(thick * 1.65));
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();

    const outOff = Math.round(thick * 0.8);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.48)';
    ctx.lineWidth = 1.25;
    roundRectPath(ctx, x - outOff, y - outOff, w + outOff * 2, h + outOff * 2, radius + outOff);
    ctx.stroke();

    const inOff = Math.round(thick * 0.82);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
    ctx.lineWidth = 1.1;
    roundRectPath(ctx, x + inOff, y + inOff, Math.max(8, w - inOff * 2), Math.max(8, h - inOff * 2), Math.max(0, radius - inOff));
    ctx.stroke();
  } else {
    // Minimal crisp white stroke
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 6;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = thick;
    roundRectPath(ctx, x, y, w, h, radius);
    ctx.stroke();
  }
  ctx.restore();

  // Optional Brand Header / Footer Pill
  const showHeader = frame.showHeader !== false;
  const chName = String(frame.channelName || '').trim() || String(fallbackName || '').trim();
  const subText = String(frame.subText || '').trim();
  const hasImg = hasValidImage(logoImg);
  if (!showHeader || (!hasImg && !chName && !subText)) return clearance;

  ctx.save();
  const titlePx = Math.max(12, Math.round(refMin * 0.030));
  const subPx = Math.max(10, Math.round(refMin * 0.020));
  const hasBoth = Boolean(chName && subText);
  const avatarD = hasImg ? Math.round(hasBoth ? (titlePx + subPx) * 1.16 : titlePx * 1.55) : 0;
  const padX = Math.round(titlePx * 0.72);
  const padY = Math.round(titlePx * 0.36);
  const gapImg = hasImg && (chName || subText) ? Math.round(titlePx * 0.48) : 0;
  const maxPillW = Math.min(w * 0.90, canvasW * 0.92);
  const maxTextW = Math.max(40, maxPillW - padX * 2 - avatarD - gapImg);

  ctx.font = `800 ${titlePx}px "Be Vietnam Pro", system-ui, sans-serif`;
  const fittedTitle = fitTextEllipsis(ctx, chName, maxTextW);
  const titleW = fittedTitle ? ctx.measureText(fittedTitle).width : 0;

  ctx.font = `600 ${subPx}px "Be Vietnam Pro", system-ui, sans-serif`;
  const fittedSub = fitTextEllipsis(ctx, subText, maxTextW);
  const subW = fittedSub ? ctx.measureText(fittedSub).width : 0;

  const textBlockW = Math.max(titleW, subW);
  const textBlockH = hasBoth ? (titlePx * 1.15 + subPx * 1.18) : (fittedTitle ? titlePx * 1.18 : subPx * 1.2);
  const pillW = Math.min(maxPillW, padX * 2 + avatarD + gapImg + textBlockW);
  const pillH = Math.max(avatarD + padY * 1.4, textBlockH + padY * 2);
  const pillX = x + (w - pillW) * 0.5;
  const isBottom = frame.headerPos === 'bottom';

  let pillY;
  if (isCanvas916 && (isBottom ? (canvasH - (y + h)) > pillH * 0.75 : y > pillH * 0.75)) {
    pillY = isBottom ? (y + h - pillH * 0.5) : (y - pillH * 0.5);
    if (isBottom) clearance.bottom = Math.round(pillH * 0.65);
    else clearance.top = Math.round(pillH * 0.65);
  } else {
    pillY = isBottom ? (y + h - pillH - thick - 6) : (y + thick + 6);
  }
  pillY = Math.max(8, Math.min(canvasH - pillH - 8, Math.round(pillY)));

  // Frosted dark pill fill + style-matched rim
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = 'rgba(10, 14, 26, 0.84)';
  roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  let pillRim = 'rgba(255, 255, 255, 0.65)';
  if (style === 'neon') pillRim = makeLinearGrad(ctx, pillX, pillY, pillX + pillW, pillY, ['#ff2e93', '#a855f7', '#38bdf8']);
  else if (style === 'gold') pillRim = makeLinearGrad(ctx, pillX, pillY, pillX + pillW, pillY, ['#fef08a', '#f59e0b', '#fde047']);
  else if (style === 'glass') pillRim = 'rgba(255, 255, 255, 0.78)';
  else if (style === 'cinema') pillRim = 'rgba(148, 163, 184, 0.55)';
  ctx.strokeStyle = pillRim;
  ctx.lineWidth = Math.max(1.5, refMin * 0.003);
  roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
  ctx.stroke();

  let cursorX = pillX + padX;
  const centerY = pillY + pillH * 0.5;
  if (hasImg) {
    const r = avatarD * 0.5;
    const acx = cursorX + r;
    drawCroppedAvatarCircle(ctx, logoImg, acx, centerY, r);
    ctx.strokeStyle = pillRim;
    ctx.lineWidth = Math.max(1.5, avatarD * 0.065);
    ctx.beginPath();
    ctx.arc(acx, centerY, r, 0, Math.PI * 2);
    ctx.stroke();
    cursorX += avatarD + gapImg;
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  if (hasBoth) {
    ctx.font = `800 ${titlePx}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fittedTitle, cursorX, centerY - subPx * 0.54);
    ctx.font = `600 ${subPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.82)';
    ctx.fillText(fittedSub, cursorX, centerY + titlePx * 0.54);
  } else if (fittedTitle) {
    ctx.font = `800 ${titlePx}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fittedTitle, cursorX, centerY);
  } else if (fittedSub) {
    ctx.font = `600 ${subPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.90)';
    ctx.fillText(fittedSub, cursorX, centerY);
  }
  ctx.restore();
  return clearance;
}

function drawChannelLogo(ctx, canvasW, canvasH, videoRect, isCanvas916, logo, logoImg) {
  if (!logo?.enabled) return;
  const hasImg = hasValidImage(logoImg);
  const channelName = String(logo.channelName || '').trim();
  if (!hasImg && !channelName) return;

  const box = (isCanvas916 && logo.anchorToVideo !== false)
    ? videoRect
    : { x: 0, y: 0, w: canvasW, h: canvasH };

  const refMin = Math.min(canvasW, canvasH);
  const sizePct = Math.max(6, Math.min(28, Number(logo.sizePct ?? 14)));
  const avatarD = Math.max(30, Math.round(refMin * (sizePct / 100)));
  const opacity = Math.max(0.2, Math.min(1, Number(logo.opacity ?? 85) / 100));
  const shape = logo.shape || 'circle';
  const layout = logo.layout || logo.badgeLayout || 'badge';
  const ringStyle = logo.ring || logo.ringStyle || 'pink';
  const corner = logo.corner || 'tl';
  const ringSpec = getRingSpec(ringStyle);
  const margin = Math.max(10, Math.round(refMin * 0.028));
  const isRight = corner === 'tr' || corner === 'br';
  const isBottom = corner === 'bl' || corner === 'br';

  ctx.save();
  ctx.globalAlpha = opacity;

  if (layout === 'pill') {
    const fontPx = Math.max(12, Math.round(avatarD * 0.25));
    const pillAvatarD = hasImg ? Math.round(avatarD * 0.72) : 0;
    const padX = Math.round(fontPx * 0.65);
    const padY = Math.round(fontPx * 0.38);
    const gap = hasImg && channelName ? Math.round(fontPx * 0.45) : 0;
    const maxPillW = Math.min(box.w - margin * 2, refMin * 0.74);
    const maxTextW = Math.max(36, maxPillW - padX * 2 - pillAvatarD - gap);

    ctx.font = `800 ${fontPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    const lines = channelName ? wrapCanvasLines(ctx, channelName, maxTextW, 2) : [];
    let textW = 0;
    for (const l of lines) textW = Math.max(textW, ctx.measureText(l).width);
    const lineH = Math.round(fontPx * 1.15);
    const textH = lines.length * lineH;

    const pillW = Math.min(maxPillW, padX * 2 + pillAvatarD + gap + textW);
    const pillH = Math.max(pillAvatarD + padY * 1.4, textH + padY * 2);
    const px = isRight ? (box.x + box.w - margin - pillW) : (box.x + margin);
    const py = isBottom ? (box.y + box.h - margin - pillH) : (box.y + margin);

    // Frosted capsule background
    ctx.save();
    ctx.shadowColor = ringSpec ? ringSpec.glow : 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = ringSpec ? 10 : 6;
    ctx.fillStyle = 'rgba(10, 14, 28, 0.78)';
    roundRectPath(ctx, px, py, pillW, pillH, pillH * 0.5);
    ctx.fill();

    if (ringSpec) {
      ctx.shadowBlur = 0;
      ctx.strokeStyle = makeLinearGrad(ctx, px, py, px + pillW, py + pillH, ringSpec.stops);
      ctx.lineWidth = Math.max(1.8, refMin * 0.0035);
      roundRectPath(ctx, px, py, pillW, pillH, pillH * 0.5);
      ctx.stroke();
    }
    ctx.restore();

    let curX = px + padX;
    const midY = py + pillH * 0.5;
    if (hasImg) {
      const r = pillAvatarD * 0.5;
      if (shape === 'rect') {
        const rr = Math.round(pillAvatarD * 0.22);
        drawCroppedAvatarRect(ctx, logoImg, curX, midY - r, pillAvatarD, pillAvatarD, rr);
        if (ringSpec) {
          ctx.strokeStyle = makeLinearGrad(ctx, curX, midY - r, curX + pillAvatarD, midY + r, ringSpec.stops);
          ctx.lineWidth = Math.max(1.8, pillAvatarD * 0.06);
          roundRectPath(ctx, curX, midY - r, pillAvatarD, pillAvatarD, rr);
          ctx.stroke();
        }
      } else {
        drawCroppedAvatarCircle(ctx, logoImg, curX + r, midY, r);
        if (ringSpec) {
          ctx.strokeStyle = makeLinearGrad(ctx, curX, midY - r, curX + pillAvatarD, midY + r, ringSpec.stops);
          ctx.lineWidth = Math.max(1.8, pillAvatarD * 0.065);
          ctx.beginPath();
          ctx.arc(curX + r, midY, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      curX += pillAvatarD + gap;
    }

    if (lines.length) {
      ctx.save();
      ctx.font = `800 ${fontPx}px "Be Vietnam Pro", system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
      ctx.shadowBlur = 4;
      const startY = midY - ((lines.length - 1) * lineH) * 0.5;
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], curX, startY + i * lineH);
      }
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  // Layout: 'badge' (circular/rect avatar + stylized bold outlined channel name overlapping bottom arc)
  const r = avatarD * 0.5;
  const ringW = Math.max(2.5, Math.round(avatarD * 0.065));
  const fontPx = Math.max(12, Math.round(avatarD * 0.23));
  const maxLabelW = Math.min(box.w - margin * 2, Math.max(avatarD * 1.75, refMin * 0.28));

  ctx.font = `800 ${fontPx}px "Be Vietnam Pro", system-ui, sans-serif`;
  const lines = channelName ? wrapCanvasLines(ctx, channelName, maxLabelW, 2) : [];
  let labelW = 0;
  for (const l of lines) labelW = Math.max(labelW, ctx.measureText(l).width);
  const lineH = Math.round(fontPx * 1.12);
  const overlapTextExtraH = lines.length ? Math.round(lines.length * lineH - r * 0.25) : 0;

  const totalW = Math.max(avatarD + ringW * 2, labelW + 10);
  const totalH = (hasImg ? avatarD + ringW * 2 : 0) + (hasImg ? Math.max(0, overlapTextExtraH) : lines.length * lineH);

  const bx = isRight ? (box.x + box.w - margin - totalW) : (box.x + margin);
  const by = isBottom ? (box.y + box.h - margin - totalH) : (box.y + margin);
  const cx = bx + totalW * 0.5;
  const cy = by + ringW + r;

  if (hasImg) {
    if (shape === 'rect') {
      const rx = cx - r;
      const ry = cy - r;
      const rr = Math.round(avatarD * 0.20);
      if (ringSpec) {
        ctx.save();
        ctx.shadowColor = ringSpec.glow;
        ctx.shadowBlur = Math.max(8, Math.round(avatarD * 0.16));
        ctx.strokeStyle = makeLinearGrad(ctx, rx, ry, rx + avatarD, ry + avatarD, ringSpec.stops);
        ctx.lineWidth = ringW;
        roundRectPath(ctx, rx, ry, avatarD, avatarD, rr);
        ctx.stroke();
        ctx.restore();
      }
      drawCroppedAvatarRect(ctx, logoImg, rx, ry, avatarD, avatarD, rr);
      if (ringSpec) {
        ctx.save();
        ctx.strokeStyle = makeLinearGrad(ctx, rx, ry, rx + avatarD, ry + avatarD, ringSpec.stops);
        ctx.lineWidth = ringW;
        roundRectPath(ctx, rx, ry, avatarD, avatarD, rr);
        ctx.stroke();
        ctx.restore();
      }
    } else {
      // Glowing outer halo behind circle
      if (ringSpec) {
        ctx.save();
        ctx.shadowColor = ringSpec.glow;
        ctx.shadowBlur = Math.max(10, Math.round(avatarD * 0.18));
        ctx.strokeStyle = makeLinearGrad(ctx, cx - r, cy - r, cx + r, cy + r, ringSpec.stops);
        ctx.lineWidth = ringW;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      drawCroppedAvatarCircle(ctx, logoImg, cx, cy, r);

      if (ringSpec) {
        ctx.save();
        ctx.strokeStyle = makeLinearGrad(ctx, cx - r, cy - r, cx + r, cy + r, ringSpec.stops);
        ctx.lineWidth = ringW;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        // Subtle inner white glossy rim
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.lineWidth = Math.max(1, ringW * 0.25);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(2, r - ringW * 0.55), 0, Math.PI * 2);
        ctx.stroke();

        // Sparkle stars & glowing dots on pink / gold rings
        if (ringSpec.sparkle) {
          const spR = Math.max(4, avatarD * 0.085);
          const rimR = r + ringW * 0.4;
          drawSparkleStar(ctx, cx + rimR * 0.72, cy - rimR * 0.70, spR, '#ffffff');
          drawSparkleStar(ctx, cx - rimR * 0.74, cy + rimR * 0.62, spR * 0.72, ringSpec.stops[0]);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx - rimR * 0.66, cy - rimR * 0.76, Math.max(1.5, spR * 0.26), 0, Math.PI * 2);
          ctx.arc(cx + rimR * 0.88, cy + rimR * 0.34, Math.max(1.5, spR * 0.22), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  if (lines.length) {
    ctx.save();
    ctx.font = `800 ${fontPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.24));
    ctx.strokeStyle = ringSpec ? ringSpec.textStroke : '#0f172a';
    ctx.shadowColor = ringSpec ? ringSpec.glow : 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ffffff';

    const textStartY = hasImg ? (cy + r * 0.88) : (by + lineH * 0.5);
    for (let i = 0; i < lines.length; i++) {
      const ly = textStartY + i * lineH;
      ctx.strokeText(lines[i], cx, ly);
      ctx.fillText(lines[i], cx, ly);
    }
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draw 1 complete video frame: video (optional 9:16 blur/black bg, mirror, zoom, rounded frame)
 * + Auto-Blur Box + Video Frame/Header + Channel Avatar Badge + Hook Title + Watermark + Subtitles.
 * Uses a tiny reusable offscreen canvas for cross-iOS Gaussian-like blur (never fails on Safari!).
 */
export function createFrameDrawer(width, height) {
  // Persistent offscreen blur canvases (NEVER reallocate .width/.height on unchanged frames -> huge 60k-frame speedup!)
  const bgBlurTmp = document.createElement('canvas');
  const bgBlurCtx = bgBlurTmp.getContext('2d', { alpha: false });
  const boxBlurTmp = document.createElement('canvas');
  const boxBlurCtx = boxBlurTmp.getContext('2d', { alpha: false });
  // Pre-rendered subtitle band cache (skips shadowBlur + strokeText + measureText on ~95% of identical frames!)
  const subCacheCanvas = document.createElement('canvas');
  const subCacheCtx = subCacheCanvas.getContext('2d');
  let lastSubKey = '';
  let lastSubY = 0;
  let lastSubH = 0;

  return function drawFrame(ctx, videoEl, timeSec, opts) {
    ctx.save();
    ctx.clearRect(0, 0, width, height);

    // 1. Draw video frame (supports <video>, WebCodecs VideoFrame, and <canvas> sources!)
    const shieldMotion = computeShieldFrameMotion(opts.antiReupLevel || 'off', timeSec);
    const zoom = Math.max(1.0, Math.min(1.30, Number(opts.zoom || 1.0) * shieldMotion.zoomMul));
    const vw = videoEl.displayWidth || videoEl.videoWidth || videoEl.width || width;
    const vh = videoEl.displayHeight || videoEl.videoHeight || videoEl.height || height;
    const isCanvas916 = !!(opts.canvas916 && vh > 0 && (vw / vh) > 0.66);
    const frameEnabled = Boolean(opts.frame?.enabled);
    const refMin = Math.min(width, height);
    const frameThick = frameEnabled
      ? Math.max(2, Math.round((Number(opts.frame.thickness ?? 5) / 720) * refMin * 1.35))
      : 0;
    const framePad = frameEnabled ? Math.max(frameThick + 4, Math.round(refMin * 0.018)) : 0;
    const frameRadius = frameEnabled
      ? Math.max(0, Math.round((Number(opts.frame.radius ?? 16) / 720) * refMin * 1.35))
      : 0;

    const getCanvasColorFilter = (fx) => {
      if (fx === 'vivid') return 'saturate(1.22) contrast(1.06) brightness(1.03)';
      if (fx === 'warm') return 'sepia(0.16) saturate(1.16) brightness(1.03)';
      if (fx === 'cool') return 'saturate(0.92) hue-rotate(-8deg) contrast(1.05)';
      if (fx === 'crisp') return 'contrast(1.14) saturate(1.06)';
      return 'none';
    };

    const rawCropTop = Math.max(0, Math.min(25, Number(opts.cropTopPct || 0)));
    const rawCropBot = Math.max(0, Math.min(25, Number(opts.cropBottomPct || 0)));
    const cropSum = rawCropTop + rawCropBot;
    const cropScale = cropSum > 44 ? (44 / cropSum) : 1;
    const cropTopFrac = (rawCropTop * cropScale) / 100;
    const cropBotFrac = (rawCropBot * cropScale) / 100;
    const effVh = Math.max(16, vh * (1 - cropTopFrac - cropBotFrac));
    const effSyBase = vh * cropTopFrac;

    const drawSourceMapped = (dx, dy, dw, dh, zFactor, clipRad = 0) => {
      const sw = vw / zFactor;
      const sh = effVh / zFactor;
      const maxPanX = Math.max(0, (vw - sw) * 0.48);
      const maxPanY = Math.max(0, (effVh - sh) * 0.48);
      const sx = Math.max(0, Math.min(vw - sw, (vw - sw) * 0.5 + Math.max(-maxPanX, Math.min(maxPanX, shieldMotion.panX * vw))));
      const sy = Math.max(effSyBase, Math.min(effSyBase + effVh - sh, effSyBase + (effVh - sh) * 0.5 + Math.max(-maxPanY, Math.min(maxPanY, shieldMotion.panY * effVh))));
      const fx = opts.colorFx || 'off';
      ctx.save();
      if (clipRad > 0) {
        roundRectPath(ctx, dx, dy, dw, dh, clipRad);
        ctx.clip();
      }
      const cssFilter = getCanvasColorFilter(fx);
      // Skip software CPU ctx.filter on mobile phones (saves 3x-5x render time!) and use fast GPU tint overlays instead
      const isMobileFast = isIosDevice() || /Android/i.test(navigator.userAgent || '');
      if (!isMobileFast && cssFilter !== 'none' && 'filter' in ctx) {
        ctx.filter = cssFilter;
      }
      if (opts.mirror) {
        ctx.translate(dx + dw, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, dw, dh);
      } else {
        ctx.drawImage(videoEl, sx, sy, sw, sh, dx, dy, dw, dh);
      }
      if (!isMobileFast && 'filter' in ctx) ctx.filter = 'none';
      // Fast GPU color-grading wash (always visible on Safari & Android with zero CPU filter stall!)
      if (fx === 'warm') {
        ctx.fillStyle = isMobileFast ? 'rgba(255, 162, 58, 0.11)' : 'rgba(255, 168, 68, 0.07)';
        ctx.fillRect(dx, dy, dw, dh);
      } else if (fx === 'cool') {
        ctx.fillStyle = isMobileFast ? 'rgba(56, 189, 248, 0.11)' : 'rgba(56, 189, 248, 0.07)';
        ctx.fillRect(dx, dy, dw, dh);
      } else if (fx === 'vivid') {
        ctx.fillStyle = isMobileFast ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.04)';
        ctx.fillRect(dx, dy, dw, dh);
      } else if (fx === 'crisp' && isMobileFast) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
        ctx.fillRect(dx, dy, dw, dh);
      }
      // v8.0.0 Smart Anti-Reup micro color-hash shift (imperceptible to human eye, breaks pixel checksum!)
      if (shieldMotion.colorShift > 0.001) {
        const pulseAlpha = shieldMotion.colorShift * (0.75 + 0.25 * Math.sin(timeSec * 0.7));
        ctx.fillStyle = `rgba(255, 248, 240, ${pulseAlpha.toFixed(4)})`;
        ctx.fillRect(dx, dy, dw, dh);
      }
      ctx.restore();
    };

    let fgX = 0;
    let fgW = width;
    let fgTop = 0;
    let fgH = height;

    if (isCanvas916) {
      if (opts.canvas916Bg === 'black') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
      } else {
        // Blurred dark cover background (Safari-safe via downscale/upscale offscreen canvas!)
        const bgScale = Math.max(width / vw, height / vh);
        const bgW = vw * bgScale;
        const bgH = vh * bgScale;
        const bgX = (width - bgW) * 0.5;
        const bgY = (height - bgH) * 0.5;
        const tw = Math.max(18, Math.round(width / 22));
        const th = Math.max(32, Math.round(height / 22));
        if (bgBlurTmp.width !== tw || bgBlurTmp.height !== th) {
          bgBlurTmp.width = tw;
          bgBlurTmp.height = th;
        }
        bgBlurCtx.imageSmoothingEnabled = true;
        bgBlurCtx.imageSmoothingQuality = 'medium';
        bgBlurCtx.drawImage(videoEl, 0, 0, vw, vh, (bgX / width) * tw, (bgY / height) * th, (bgW / width) * tw, (bgH / height) * th);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(bgBlurTmp, 0, 0, tw, th, -8, -8, width + 16, height + 16);
        ctx.fillStyle = 'rgba(8, 12, 22, 0.42)';
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      fgX = framePad;
      fgW = Math.max(32, width - framePad * 2);
      fgH = Math.min(height - framePad * 2, Math.round(fgW * (vh / vw)));
      fgTop = Math.round((height - fgH) * 0.5);
      drawSourceMapped(fgX, fgTop, fgW, fgH, zoom, frameRadius);
    } else {
      if (frameEnabled) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
        fgX = framePad;
        fgTop = framePad;
        fgW = Math.max(32, width - framePad * 2);
        fgH = Math.max(32, height - framePad * 2);
        drawSourceMapped(fgX, fgTop, fgW, fgH, zoom, frameRadius);
      } else {
        drawSourceMapped(0, 0, width, height, zoom, 0);
      }
    }

    const videoRect = { x: fgX, y: fgTop, w: fgW, h: fgH };

    // 2. Auto-Blur Box (works identically on iOS Safari & Chrome, aligned 1:1 with preview overlay!)
    if (opts.blurEnabled && opts.blurRect) {
      const bx = Math.round(opts.blurRect.x * width);
      const by = Math.round(opts.blurRect.y * height);
      const bw = Math.max(8, Math.round(opts.blurRect.w * width));
      const bh = Math.max(8, Math.round(opts.blurRect.h * height));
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
        if (boxBlurTmp.width !== tw || boxBlurTmp.height !== th) {
          boxBlurTmp.width = tw;
          boxBlurTmp.height = th;
        }
        boxBlurCtx.imageSmoothingEnabled = true;
        boxBlurCtx.imageSmoothingQuality = 'medium';
        boxBlurCtx.drawImage(ctx.canvas, bx, by, bw, bh, 0, 0, tw, th);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(boxBlurTmp, 0, 0, tw, th, bx - 4, by - 4, bw + 8, bh + 8);
        if (opts.blurMode === 'blur_dark') {
          ctx.fillStyle = 'rgba(8, 12, 20, 0.45)';
          ctx.fillRect(bx, by, bw, bh);
        }
      }
      ctx.restore();
    }

    // 2.2 Video Frame / Border + optional Brand Header/Footer Pill (v7.4.0)
    const frameClearance = drawVideoFrame(
      ctx,
      width,
      height,
      videoRect,
      isCanvas916,
      opts.frame,
      opts.logoImg,
      opts.logo?.channelName || ''
    );

    // 2.4 Circular Channel Avatar Badge (v7.4.0)
    drawChannelLogo(ctx, width, height, videoRect, isCanvas916, opts.logo, opts.logoImg);

    // 0. v7.5.0: Auto-Outro Channel Follow CTA Card (or Custom Outro Image when selected)
    if (opts.outroEnabled && opts.srcDurationSec > 0 && timeSec >= opts.srcDurationSec - 0.02) {
      const outroProg = Math.max(0, Math.min(1, (timeSec - opts.srcDurationSec) / 0.45));
      ctx.save();
      if (hasValidImage(opts.outroImg)) {
        // Cover-fit custom Outro image with smooth fade-in
        ctx.fillStyle = '#030712';
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = Math.max(0.25, outroProg);
        drawCroppedAvatarRect(ctx, opts.outroImg, 0, 0, width, height, 0);
        const customCta = String(opts.outroText || '').trim();
        const customSub = String(opts.outroSubText || '').trim();
        if (customCta || customSub) {
          const scrim = ctx.createLinearGradient(0, height * 0.58, 0, height);
          scrim.addColorStop(0, 'rgba(3,7,18,0)');
          scrim.addColorStop(1, 'rgba(3,7,18,0.82)');
          ctx.fillStyle = scrim;
          ctx.fillRect(0, height * 0.58, width, height * 0.42);
          const refMinO = Math.min(width, height);
          const cxO = width * 0.5;
          let ty = Math.round(height * 0.77);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          if (customCta) {
            const ctaF = Math.max(18, Math.round(refMinO * 0.046));
            ctx.font = `800 ${ctaF}px "Be Vietnam Pro", system-ui, sans-serif`;
            const cLines = wrapCanvasLines(ctx, customCta, width * 0.84, 2);
            const cLineH = Math.round(ctaF * 1.2);
            ctx.lineWidth = Math.max(3, Math.round(ctaF * 0.14));
            ctx.strokeStyle = 'rgba(0,0,0,0.85)';
            ctx.fillStyle = '#ffffff';
            for (let i = 0; i < cLines.length; i++) {
              ctx.strokeText(cLines[i], cxO, ty + i * cLineH);
              ctx.fillText(cLines[i], cxO, ty + i * cLineH);
            }
            ty += cLines.length * cLineH + Math.round(refMinO * 0.02);
          }
          if (customSub) {
            const subF = Math.max(14, Math.round(refMinO * 0.032));
            ctx.font = `600 ${subF}px "Be Vietnam Pro", system-ui, sans-serif`;
            ctx.fillStyle = 'rgba(226,232,240,0.92)';
            ctx.fillText(customSub, cxO, ty);
          }
        }
        ctx.restore();
        ctx.restore();
        return;
      }
      const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.42, 10, width * 0.5, height * 0.42, Math.max(width, height) * 0.78);
      bgGrad.addColorStop(0, '#1e1b4b');
      bgGrad.addColorStop(0.55, '#0f172a');
      bgGrad.addColorStop(1, '#030712');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      ctx.globalAlpha = Math.max(0.2, outroProg);
      const refMinO = Math.min(width, height);
      const cxO = width * 0.5;
      const avDia = Math.round(refMinO * 0.27);
      const avCy = Math.round(height * 0.37);
      const glow = ctx.createRadialGradient(cxO, avCy, 8, cxO, avCy, refMinO * 0.42);
      glow.addColorStop(0, 'rgba(236,72,153,0.38)');
      glow.addColorStop(0.5, 'rgba(139,92,246,0.18)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cxO, avCy, refMinO * 0.42, 0, Math.PI * 2);
      ctx.fill();

      if (hasValidImage(opts.logoImg)) {
        drawCroppedAvatarCircle(ctx, opts.logoImg, cxO, avCy, avDia * 0.5);
        ctx.strokeStyle = '#ff4fd8';
        ctx.lineWidth = Math.max(4, avDia * 0.048);
        ctx.beginPath();
        ctx.arc(cxO, avCy, avDia * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const cGrad = ctx.createLinearGradient(cxO - avDia * 0.5, avCy - avDia * 0.5, cxO + avDia * 0.5, avCy + avDia * 0.5);
        cGrad.addColorStop(0, '#ff4fd8');
        cGrad.addColorStop(1, '#6366f1');
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.arc(cxO, avCy, avDia * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `800 ${Math.round(avDia * 0.42)}px "Be Vietnam Pro", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('🔔', cxO, avCy);
      }

      let curY = avCy + avDia * 0.5 + Math.round(refMinO * 0.055);
      const chName = String(opts.logo?.channelName || opts.frame?.channelName || '').trim();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      if (chName) {
        const nf = Math.max(22, Math.round(refMinO * 0.058));
        ctx.font = `800 ${nf}px "Be Vietnam Pro", system-ui, sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(chName, cxO, curY);
        curY += Math.round(nf * 1.45);
      }

      const ctaText = String(opts.outroText || '').trim() || 'Follow kênh để xem Phần tiếp theo! 🔔';
      const ctaF = Math.max(18, Math.round(refMinO * 0.046));
      ctx.font = `800 ${ctaF}px "Be Vietnam Pro", system-ui, sans-serif`;
      const cLines = wrapCanvasLines(ctx, ctaText, width * 0.78, 3);
      const cLineH = Math.round(ctaF * 1.22);
      let cMaxW = 0;
      for (const cl of cLines) cMaxW = Math.max(cMaxW, ctx.measureText(cl).width);
      const pPadX = Math.round(ctaF * 0.85);
      const pPadY = Math.round(ctaF * 0.45);
      const pW = Math.min(width * 0.9, cMaxW + pPadX * 2);
      const pH = cLines.length * cLineH + pPadY * 2;
      const pGrad = ctx.createLinearGradient(cxO - pW * 0.5, curY, cxO + pW * 0.5, curY + pH);
      pGrad.addColorStop(0, '#ec4899');
      pGrad.addColorStop(0.5, '#8b5cf6');
      pGrad.addColorStop(1, '#3b82f6');
      ctx.fillStyle = pGrad;
      roundRectPath(ctx, cxO - pW * 0.5, curY, pW, pH, Math.round(pH * 0.45));
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < cLines.length; i++) {
        ctx.fillText(cLines[i], cxO, curY + pPadY + i * cLineH + cLineH * 0.5);
      }
      curY += pH + Math.round(refMinO * 0.04);

      const subT = String(opts.outroSubText || '').trim() || 'Nhấn ❤️ Tim & Lưu video để không bỏ lỡ nhé!';
      ctx.font = `600 ${Math.max(14, Math.round(refMinO * 0.034))}px "Be Vietnam Pro", system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(226,232,240,0.88)';
      ctx.textBaseline = 'top';
      ctx.fillText(subT, cxO, curY);
      ctx.restore();
      ctx.restore();
      return;
    }

    // 2.5 Viral Hook Title Banner (v6.0.0 + v7.4.0 + v7.5.0 {part} badge)
    let partEmbeddedInHook = false;
    const activePartBadge = opts.autoSplitEnabled && opts.splitPartSec > 0 && opts.srcDurationSec > opts.splitPartSec + 4
      ? `${(opts.splitPrefix || 'Phần ').trim()} ${Math.min(Math.ceil(opts.srcDurationSec / opts.splitPartSec), Math.floor(timeSec / opts.splitPartSec) + 1)}/${Math.ceil(opts.srcDurationSec / opts.splitPartSec)}`
      : '';
    if (opts.hookEnabled && opts.hookText) {
      let hookDisplay = String(opts.hookText).trim();
      if (activePartBadge && /\{part\}/i.test(hookDisplay)) {
        hookDisplay = hookDisplay.replace(/\{part\}/gi, activePartBadge);
        partEmbeddedInHook = true;
      }
      const hookScale = Math.max(0.75, Math.min(1.35, Number(opts.hookSizePct || 100) / 100));
      const hFont = Math.max(16, Math.round(refMin * 0.052 * hookScale));
      ctx.save();
      ctx.font = `800 ${hFont}px "Be Vietnam Pro", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const hLines = wrapCanvasLines(ctx, hookDisplay, width * 0.84, 3);
      const hLineH = Math.round(hFont * 1.18);
      let maxW = 0;
      for (const l of hLines) maxW = Math.max(maxW, ctx.measureText(l).width);
      const padX = Math.round(hFont * 0.55);
      const padY = Math.round(hFont * 0.32);
      const boxW = Math.min(width * 0.92, maxW + padX * 2);
      const boxH = hLines.length * hLineH + padY * 2;

      let topY;
      if (isCanvas916 && fgTop > 40) {
        if (opts.hookPos === 'bottom') {
          const barTop = fgTop + fgH + frameClearance.bottom + 8;
          const barAvail = Math.max(boxH, height - barTop - 10);
          topY = Math.round(barTop + (barAvail - boxH) * 0.42);
          topY = Math.max(barTop, Math.min(height - boxH - 10, topY));
        } else {
          const barBottom = Math.max(boxH + 12, fgTop - frameClearance.top - 8);
          topY = Math.round((barBottom - boxH) * 0.52);
          topY = Math.max(10, Math.min(barBottom - boxH, topY));
        }
      } else {
        topY = opts.hookPos === 'bottom'
          ? Math.round(height * 0.78 - boxH * 0.5)
          : Math.round(height * 0.075);
      }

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

    // 2.6 Auto-Split Part Badge (PHẦN 1/N)
    if (activePartBadge && !partEmbeddedInHook && opts.splitBadge !== false) {
      const bTxt = activePartBadge.toUpperCase();
      const bFont = Math.max(15, Math.round(refMin * 0.036));
      ctx.save();
      ctx.font = `800 ${bFont}px "Be Vietnam Pro", system-ui, sans-serif`;
      const tw = ctx.measureText(bTxt).width;
      const bPadX = Math.round(bFont * 0.62);
      const bPadY = Math.round(bFont * 0.34);
      const bw = tw + bPadX * 2;
      const bh = bFont + bPadY * 2;
      const bx = width - Math.max(14, Math.round(width * 0.035)) - bw;
      const by = Math.max(16, fgTop > bh + 24 ? fgTop - bh - 12 : Math.round(width * 0.035));
      const bg = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
      bg.addColorStop(0, '#ec4899');
      bg.addColorStop(1, '#8b5cf6');
      ctx.fillStyle = bg;
      roundRectPath(ctx, bx, by, bw, bh, bh * 0.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.lineWidth = Math.max(1.5, bFont * 0.07);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bTxt, bx + bw * 0.5, by + bh * 0.5);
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

    // 4. Vietnamese Subtitles (+ v8.0.0 Viral 2027 Animated Templates, Keyword Highlight, Auto-Emoji, Karaoke & Bilingual!)
    if (opts.subEnabled && opts.cues?.length) {
      const cue = findActiveCue(opts.cues, timeSec);
      const cleanCueText = cue && cue.text ? stripSpeakerTag(cue.text) : '';
      if (cue && cleanCueText) {
        const tplId = opts.viralTemplate || 'classic';
        const tpl = getViralTemplate(tplId);
        const origRaw = opts.bilingualEnabled ? finalSanitizeSubtitle(cue.orig || '', { keepNewlines: true }) : '';
        const biPos = opts.bilingualPos === 'bottom' ? 'bottom' : 'top';
        const highlightKw = opts.viralHighlight !== false && (tplId !== 'classic' || Boolean(opts.viralHighlight));
        const autoEmoji = Boolean(opts.viralAutoEmoji);
        const tokens = tokenizeViralText(cleanCueText, {
          highlightKeywords: highlightKw,
          autoEmoji,
          uppercase: Boolean(tpl.uppercase),
        });
        const timing = computeViralWordTiming(
          tokens,
          Number(cue.start) || 0,
          Number(cue.end) || 0,
          timeSec,
          Boolean(opts.karaokeEnabled || tpl.bounce),
          Boolean(tpl.bounce)
        );
        const subKey = `${tplId}|${cleanCueText}|${origRaw}|${timing.activeWordIdx}|${timing.wordPopStep}|${timing.cuePopStep}|${opts.subSize || 32}|${opts.subFont || ''}|${opts.subColor || ''}|${opts.karaokeColor || ''}|${opts.karaokeEnabled ? 1 : 0}|${opts.subBg ? 1 : 0}|${opts.subMarginV || 16}|${opts.subMaxLines || 2}|${biPos}|${opts.bilingualColor || ''}|${highlightKw ? 1 : 0}|${autoEmoji ? 1 : 0}`;
        if (subKey !== lastSubKey) {
          const renderedBand = renderViralSubtitleBand({
            subCacheCanvas,
            subCacheCtx,
            width,
            height,
            cleanCueText,
            origRaw,
            opts: { ...opts, viralTemplate: tplId, viralHighlight: highlightKw, viralAutoEmoji: autoEmoji },
            tokens,
            timing,
            wrapOrigLines: wrapCanvasLines,
          });
          lastSubKey = subKey;
          lastSubY = renderedBand ? renderedBand.bandTop : 0;
          lastSubH = renderedBand ? renderedBand.bandH : 0;
        }
        if (lastSubH > 0) {
          ctx.drawImage(subCacheCanvas, 0, lastSubY);
        }
      }
    }

    ctx.restore();
  };
}

async function seekVideo(videoEl, timeSec) {
  const maxT = Number.isFinite(videoEl.duration) && videoEl.duration > 0.04 ? videoEl.duration - 0.04 : Math.max(0, timeSec);
  const target = Math.max(0, Math.min(maxT, timeSec));
  if (Math.abs((videoEl.currentTime || 0) - target) < 0.005) return;
  return new Promise((resolve) => {
    let done = false;
    let timer = 0;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      videoEl.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const onSeeked = () => finish();
    timer = setTimeout(finish, 900);
    videoEl.addEventListener('seeked', onSeeked, { once: true });
    try {
      videoEl.currentTime = target;
    } catch {
      finish();
    }
  });
}

function formatEtaShort(sec) {
  if (!Number.isFinite(sec) || sec < 1) return '<1s';
  const s = Math.ceil(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}p ${r}s` : `${m}p`;
}

function waitForQueueBelow(codec, maxQueue, getErr, signal) {
  const getQ = () => (codec.encodeQueueSize !== undefined ? codec.encodeQueueSize : codec.decodeQueueSize);
  if (getQ() <= maxQueue) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = 0;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { codec.removeEventListener?.('dequeue', onDeq); } catch {}
    };
    const check = () => {
      if (signal?.aborted) { cleanup(); reject(new Error('Đã hủy tác vụ.')); return true; }
      const err = getErr?.();
      if (err) { cleanup(); reject(err); return true; }
      if (getQ() <= maxQueue) { cleanup(); resolve(); return true; }
      return false;
    };
    const onDeq = () => { check(); };
    try { codec.addEventListener?.('dequeue', onDeq); } catch {}
    timer = setTimeout(() => {
      cleanup();
      if (signal?.aborted) reject(new Error('Đã hủy tác vụ.'));
      else if (getErr?.()) reject(getErr());
      else resolve();
    }, 16);
    check();
  });
}

export async function checkWebCodecsSupport(width, height, bitrate, sampleRate = 44100) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' || typeof Mp4Muxer === 'undefined') {
    return { supported: false, reason: 'Thiếu WebCodecs API' };
  }
  const videoCandidates = ['avc1.64002a', 'avc1.4d002a', 'avc1.42e01f', 'avc1.640028'];
  let chosenVideoCodec = null;
  let chosenEncoderConfig = null;
  // NEVER use latencyMode:'realtime' for offline MP4 export — Apple VideoToolbox / HW encoders drop frames & desync A/V!
  const hwVariants = [
    { hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality' },
    { hardwareAcceleration: 'prefer-hardware' },
    {},
  ];
  for (const extra of hwVariants) {
    for (const codec of videoCandidates) {
      try {
        const cfg = {
          codec,
          width,
          height,
          bitrate,
          framerate: 24,
          avc: { format: 'avc' },
          ...extra,
        };
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res?.supported) {
          chosenVideoCodec = codec;
          chosenEncoderConfig = cfg;
          break;
        }
      } catch {}
    }
    if (chosenVideoCodec) break;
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
    supported: Boolean(chosenVideoCodec),
    videoCodec: chosenVideoCodec,
    encoderConfig: chosenEncoderConfig,
    audioSupported,
    reason: audioSupported ? 'ok' : 'ok (WASM AAC-LC)',
  };
}

/**
 * Tier 1-TURBO: Zero-Seek Hardware WebCodecs VideoDecoder -> Canvas -> VideoEncoder (5x-15x faster than seekVideo!)
 * Streams 2MB MP4 slices sequentially straight through GPU VideoDecoder (0 seeks, <=2 VideoFrames in VRAM!).
 * Returns true if completed cleanly, or false to fall back seamlessly to <video> loop (e.g., HEVC/WebM).
 */
async function decodeAndEncodeViaTurboDecoder({
  sourceFile,
  canvas,
  ctx,
  drawFrame,
  drawOpts,
  videoEncoder,
  durationSec,
  fps,
  totalFrames,
  keptIntervals,
  progressBase,
  progressSpan,
  getEncodeError,
  onProgress,
  signal,
}) {
  if (!sourceFile || typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') {
    return false;
  }

  let idx;
  try {
    idx = await parseMp4H264IndexFromBlob(sourceFile);
  } catch (e) {
    console.info('Turbo Decoder skipped (non-H.264/MP4):', e?.message);
    return false;
  }

  const codecCandidates = [idx.codec, ...(Array.isArray(idx.fallbackCodecs) ? idx.fallbackCodecs : [])].filter(Boolean);
  let decCfg = null;
  for (const hw of ['prefer-hardware', 'no-preference']) {
    for (const c of codecCandidates) {
      const tryCfg = {
        codec: c,
        codedWidth: idx.codedWidth,
        codedHeight: idx.codedHeight,
        ...(idx.description ? { description: idx.description } : {}),
        hardwareAcceleration: hw,
        optimizeForLatency: false,
      };
      try {
        const sup = await VideoDecoder.isConfigSupported(tryCfg);
        if (sup?.supported) {
          decCfg = tryCfg;
          break;
        }
      } catch {}
    }
    if (decCfg) break;
  }
  if (!decCfg) return false;

  // Build ordered intervals (default: single [0, durationSec] interval)
  const intervals = (keptIntervals && keptIntervals.length)
    ? keptIntervals
    : [{ srcStart: 0, srcEnd: durationSec, outStart: 0 }];

  // Group output frame indices into their corresponding kept interval
  const frameDurUs = Math.round(1_000_000 / fps);
  const perIntervalFrames = intervals.map(() => []);
  for (let i = 0; i < totalFrames; i++) {
    const outT = Math.min(durationSec - 0.005, i / fps);
    let ivIdx = intervals.length - 1;
    let srcT = intervals[ivIdx].srcEnd;
    for (let k = 0; k < intervals.length; k++) {
      const iv = intervals[k];
      const segDur = iv.srcEnd - iv.srcStart;
      if (outT <= iv.outStart + segDur + 0.0005 || k === intervals.length - 1) {
        ivIdx = k;
        const local = Math.max(0, Math.min(segDur, outT - iv.outStart));
        srcT = Math.min(iv.srcEnd, iv.srcStart + local);
        break;
      }
    }
    perIntervalFrames[ivIdx].push({ outIdx: i, srcT });
  }

  // Optional rotation canvas for vertical camera MP4s with tkhd rotation (90/180/270)
  let rotCanvas = null;
  let rotCtx = null;
  const rot = idx.rotation || 0;
  if (rot !== 0) {
    rotCanvas = document.createElement('canvas');
    rotCanvas.width = (rot === 90 || rot === 270) ? idx.codedHeight : idx.codedWidth;
    rotCanvas.height = (rot === 90 || rot === 270) ? idx.codedWidth : idx.codedHeight;
    rotCtx = rotCanvas.getContext('2d', { alpha: false });
  }

  const drawFromVf = (vf, srcT) => {
    if (!rotCanvas) {
      drawFrame(ctx, vf, srcT, drawOpts);
      return;
    }
    const rw = rotCanvas.width;
    const rh = rotCanvas.height;
    const fw = vf.displayWidth || idx.codedWidth;
    const fh = vf.displayHeight || idx.codedHeight;
    rotCtx.save();
    rotCtx.setTransform(1, 0, 0, 1, 0, 0);
    rotCtx.translate(rw * 0.5, rh * 0.5);
    rotCtx.rotate((rot * Math.PI) / 180);
    rotCtx.drawImage(vf, -fw * 0.5, -fh * 0.5, fw, fh);
    rotCtx.restore();
    drawFrame(ctx, rotCanvas, srcT, drawOpts);
  };

  let encodedCount = 0;
  let lastProgressTick = 0;
  const exportStartMs = performance.now();
  const mobile = isIosDevice();
  const maxEncQ = mobile ? 3 : 16;
  const maxDecQ = mobile ? 6 : 14;
  const maxReadyQ = mobile ? 4 : 8;

  const emitCanvasFrame = (outIdx, vf, srcT) => {
    drawFromVf(vf, srcT);
    const outTsUs = Math.round((outIdx * 1_000_000) / fps);
    const nextTsUs = Math.round(((outIdx + 1) * 1_000_000) / fps);
    const outVf = new VideoFrame(canvas, {
      timestamp: outTsUs,
      duration: Math.max(1, nextTsUs - outTsUs),
    });
    videoEncoder.encode(outVf, { keyFrame: outIdx % (fps * 2) === 0 });
    outVf.close();
    encodedCount++;
    const now = performance.now();
    if (encodedCount === totalFrames || now - lastProgressTick > 160) {
      lastProgressTick = now;
      const pct = progressBase + Math.round((encodedCount / totalFrames) * progressSpan);
      const elapsedSec = Math.max(0.1, (now - exportStartMs) / 1000);
      const speedFps = Math.round(encodedCount / elapsedSec);
      const etaTxt = encodedCount >= 24 && encodedCount < totalFrames
        ? ` · còn ~${formatEtaShort((totalFrames - encodedCount) / Math.max(1, encodedCount / elapsedSec))}`
        : '';
      onProgress?.(pct, `⚡ Turbo GPU (${speedFps} fps${etaTxt}) — ${encodedCount}/${totalFrames} khung`);
    }
  };

  // Sequential decode per interval (0 random seeks!) — respects MP4 elst edit-list offset for exact A/V sync!
  const { sampleCount, offsets, sizes, ptsUs, durUs, isKey } = idx;
  const elstOffsetUs = Number(idx.elstOffsetUs || 0);
  const SLICE_BUDGET = mobile ? (2 * 1024 * 1024) : (8 * 1024 * 1024); // 8MB slices on PC, 2MB on iOS!

  for (let ivIdx = 0; ivIdx < intervals.length; ivIdx++) {
    const iv = intervals[ivIdx];
    const targets = perIntervalFrames[ivIdx];
    if (!targets.length) continue;
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    if (getEncodeError()) throw getEncodeError();

    // Find nearest keyframe at or before iv.srcStart in raw media PTS space (shifted by elstOffsetUs!)
    const startUs = Math.max(0, iv.srcStart * 1_000_000 + elstOffsetUs);
    const endUs = Math.max(startUs + 50_000, (iv.srcEnd + 0.6) * 1_000_000 + elstOffsetUs);
    let firstAtOrAfter = 0;
    for (let s = 0; s < sampleCount; s++) {
      if (ptsUs[s] >= startUs) { firstAtOrAfter = s; break; }
      firstAtOrAfter = s;
    }
    let startKey = firstAtOrAfter;
    while (startKey > 0 && !isKey[startKey]) startKey--;
    // If the keyframe itself has pts slightly > startUs (B-frame reorder), step back one more keyframe if available
    if (startKey > 0 && ptsUs[startKey] > startUs + 50_000) {
      startKey--;
      while (startKey > 0 && !isKey[startKey]) startKey--;
    }

    let endSample = sampleCount - 1;
    for (let s = startKey; s < sampleCount; s++) {
      if (ptsUs[s] > endUs && s > startKey + 4) {
        endSample = s;
        break;
      }
    }

    // Decoded frame queue (tiny: holds at most ~6 GPU frames; drained synchronously by pumpLoop)
    let decodeErr = null;
    const readyFrames = [];
    const decoder = new VideoDecoder({
      output: (vf) => { readyFrames.push(vf); },
      error: (e) => { decodeErr = e; },
    });
    decoder.configure(decCfg);

    let prev = null; // { vf, sec }
    let tPtr = 0;

    const drainReadyFrames = async (isFinalFlush = false) => {
      while (readyFrames.length > 0) {
        const curVf = readyFrames.shift();
        const curSec = ((curVf.timestamp || 0) - elstOffsetUs) / 1_000_000;
        if (prev) {
          const midSec = (prev.sec + curSec) * 0.5;
          while (tPtr < targets.length && targets[tPtr].srcT <= midSec) {
            if (signal?.aborted) { prev.vf.close(); curVf.close(); throw new Error('Đã hủy tác vụ.'); }
            if (getEncodeError()) { prev.vf.close(); curVf.close(); throw getEncodeError(); }
            emitCanvasFrame(targets[tPtr].outIdx, prev.vf, targets[tPtr].srcT);
            tPtr++;
            if (videoEncoder.encodeQueueSize > maxEncQ) {
              await waitForQueueBelow(videoEncoder, maxEncQ, getEncodeError, signal);
            }
          }
          prev.vf.close();
        }
        prev = { vf: curVf, sec: curSec };
      }
      if (isFinalFlush && prev) {
        while (tPtr < targets.length) {
          if (signal?.aborted) { prev.vf.close(); prev = null; throw new Error('Đã hủy tác vụ.'); }
          if (getEncodeError()) { prev.vf.close(); prev = null; throw getEncodeError(); }
          emitCanvasFrame(targets[tPtr].outIdx, prev.vf, targets[tPtr].srcT);
          tPtr++;
          if (videoEncoder.encodeQueueSize > maxEncQ) {
            await waitForQueueBelow(videoEncoder, maxEncQ, getEncodeError, signal);
          }
        }
        prev.vf.close();
        prev = null;
      }
    };

    try {
      let s = startKey;
      while (s <= endSample && tPtr < targets.length) {
        if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
        if (decodeErr) throw decodeErr;
        if (getEncodeError()) throw getEncodeError();

        // Batch contiguous file bytes up to ~2MB per Blob.slice() read
        const batchStartIdx = s;
        const baseOff = offsets[batchStartIdx];
        let batchEndOff = baseOff + sizes[batchStartIdx];
        let batchEndIdx = batchStartIdx;
        while (batchEndIdx + 1 <= endSample) {
          const nextOff = offsets[batchEndIdx + 1];
          const nextEnd = nextOff + sizes[batchEndIdx + 1];
          if (nextOff < baseOff || nextEnd - baseOff > SLICE_BUDGET) break;
          batchEndOff = Math.max(batchEndOff, nextEnd);
          batchEndIdx++;
        }

        const sliceBytes = new Uint8Array(await sourceFile.slice(baseOff, batchEndOff).arrayBuffer());

        for (let k = batchStartIdx; k <= batchEndIdx && tPtr < targets.length; k++) {
          if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
          if (decodeErr) throw decodeErr;
          const rel = offsets[k] - baseOff;
          const sz = sizes[k];
          if (rel < 0 || rel + sz > sliceBytes.byteLength || sz <= 0) continue;

          decoder.decode(new EncodedVideoChunk({
            type: isKey[k] ? 'key' : 'delta',
            timestamp: ptsUs[k],
            duration: durUs[k],
            data: sliceBytes.subarray(rel, rel + sz),
          }));

          // Keep decode & ready queues bounded with zero-sleep ondequeue backpressure!
          while (decoder.decodeQueueSize > maxDecQ || readyFrames.length > maxReadyQ) {
            await drainReadyFrames(false);
            if (decoder.decodeQueueSize > maxDecQ) {
              await waitForQueueBelow(decoder, maxDecQ, () => decodeErr || getEncodeError(), signal);
            }
          }
          if (readyFrames.length > 0) {
            await drainReadyFrames(false);
          }
        }
        s = batchEndIdx + 1;
      }

      if (decoder.state === 'configured') {
        await decoder.flush();
      }
      if (decodeErr) throw decodeErr;
      await drainReadyFrames(true);
    } catch (err) {
      while (readyFrames.length > 0) { try { readyFrames.shift().close(); } catch {} }
      if (prev) { try { prev.vf.close(); } catch {} prev = null; }
      try { if (decoder.state !== 'closed') decoder.close(); } catch {}
      // If aborted or already encoded frames, propagate; if failed before emitting any frame, allow graceful fallback!
      if (signal?.aborted || String(err?.message || '').includes('Đã hủy') || encodedCount > 0) {
        throw err;
      }
      console.warn('Turbo Decoder failed before frame 0, falling back to <video>:', err?.message);
      return false;
    } finally {
      while (readyFrames.length > 0) { try { readyFrames.shift().close(); } catch {} }
      if (prev) { try { prev.vf.close(); } catch {} prev = null; }
      try { if (decoder.state !== 'closed') decoder.close(); } catch {}
    }
  }

  return encodedCount > 0;
}

/**
 * Tier 1: Ultra-Fast WebCodecs H.264 + (Native AAC or WASM AAC-LC) -> MP4 via self-hosted Mp4Muxer
 */
async function exportViaWebCodecs({ videoEl, sourceFile = null, masterAudioBuffer, durationSec, width, height, bitrate, videoCodec, encoderConfig = null, drawOpts, keptIntervals = null, customDrawFrame = null, progressBase = 74, progressSpan = 24, onProgress, signal }) {
  const fps = 24;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const hasAudio = Boolean(masterAudioBuffer && masterAudioBuffer.length > 0);
  const sampleRate = masterAudioBuffer?.sampleRate || 48000;

  let encodedAudio = null;
  if (hasAudio) {
    encodedAudio = await encodeAudioBufferToAac(masterAudioBuffer, {
      bitrateKbps: 128,
      onProgress,
      signal,
    });
  }

  const target = new Mp4Muxer.ArrayBufferTarget();
  const muxer = new Mp4Muxer.Muxer({
    target,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width, height },
    ...(encodedAudio?.frames?.length
      ? { audio: { codec: 'aac', sampleRate: encodedAudio.sampleRate, numberOfChannels: encodedAudio.numberOfChannels } }
      : {}),
  });

  if (encodedAudio?.frames?.length) {
    const audioMeta = {
      decoderConfig: {
        codec: 'mp4a.40.2',
        sampleRate: encodedAudio.sampleRate,
        numberOfChannels: encodedAudio.numberOfChannels,
        description: encodedAudio.description,
      },
    };
    for (let i = 0; i < encodedAudio.frames.length; i++) {
      const f = encodedAudio.frames[i];
      muxer.addAudioChunkRaw(f.data, 'key', f.timestampUs, f.durationUs, i === 0 ? audioMeta : undefined);
    }
  }

  let encodeError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encodeError = e; },
  });
  videoEncoder.configure(encoderConfig || {
    codec: videoCodec,
    width,
    height,
    bitrate,
    framerate: fps,
    avc: { format: 'avc' },
  });

  let usedTurbo = false;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    const drawFrame = customDrawFrame || createFrameDrawer(width, height);

    // Try Zero-Seek Hardware VideoDecoder FIRST (5x-15x faster than seekVideo!)
    if (sourceFile && !customDrawFrame) {
      usedTurbo = await decodeAndEncodeViaTurboDecoder({
        sourceFile,
        canvas,
        ctx,
        drawFrame,
        drawOpts,
        videoEncoder,
        durationSec,
        fps,
        totalFrames,
        keptIntervals,
        progressBase,
        progressSpan,
        getEncodeError: () => encodeError,
        onProgress,
        signal,
      });
    }

    if (!usedTurbo) {
      // Fallback: deterministic <video> frame-by-frame loop (for HEVC/MOV/WebM/customDrawFrame)
      videoEl.pause();
      videoEl.muted = true;

      const frameDurUs = Math.round(1_000_000 / fps);
      const hasIntervals = Boolean(keptIntervals && keptIntervals.length);
      const maxQ = isIosDevice() ? 3 : 16;
      const fbStartMs = performance.now();
      let lastFbTick = 0;
      for (let i = 0; i < totalFrames; i++) {
        if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
        if (encodeError) throw encodeError;

        const outT = Math.min(durationSec - 0.02, i / fps);
        const srcT = hasIntervals ? mapOutTimeToSrcTime(outT, keptIntervals) : outT;
        await seekVideo(videoEl, srcT);
        drawFrame(ctx, videoEl, srcT, drawOpts);

        const outTsUs = Math.round((i * 1_000_000) / fps);
        const nextTsUs = Math.round(((i + 1) * 1_000_000) / fps);
        const vf = new VideoFrame(canvas, {
          timestamp: outTsUs,
          duration: Math.max(1, nextTsUs - outTsUs),
        });
        videoEncoder.encode(vf, { keyFrame: i % (fps * 2) === 0 });
        vf.close();

        if (videoEncoder.encodeQueueSize > maxQ) {
          await waitForQueueBelow(videoEncoder, maxQ, () => encodeError, signal);
        }

        const now = performance.now();
        if (i === totalFrames - 1 || now - lastFbTick > 180) {
          lastFbTick = now;
          const doneF = i + 1;
          const pct = progressBase + Math.round((doneF / totalFrames) * progressSpan);
          const elapsedSec = Math.max(0.1, (now - fbStartMs) / 1000);
          const speedFps = Math.round(doneF / elapsedSec);
          const etaTxt = doneF >= 12 && doneF < totalFrames
            ? ` · còn ~${formatEtaShort((totalFrames - doneF) / Math.max(1, doneF / elapsedSec))}`
            : '';
          onProgress?.(pct, `🎬 WebCodecs (${speedFps} fps${etaTxt}) — ${doneF}/${totalFrames} khung`);
        }
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();
    muxer.finalize();

    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      mimeType: 'video/mp4',
      engineUsed: `${usedTurbo ? 'Turbo GPU' : 'WebCodecs'} H.264 + ${encodedAudio?.engine || 'AAC'}`,
      audioFrames: encodedAudio?.frames?.length || 0,
      audioPeak: encodedAudio?.peak ?? 0,
    };
  } finally {
    try { if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close(); } catch {}
  }
}

/**
 * Tier 2: Safari Native Hardware MediaRecorder ('video/mp4') Fallback
 * Guarantees MP4 video + mixed Vietnamese audio on ALL iOS 15-26 Safari devices!
 */
async function exportViaMediaRecorder({ videoEl, masterAudioBuffer, durationSec, width, height, bitrate, drawOpts, keptIntervals = null, customDrawFrame = null, progressBase = 74, progressSpan = 18, audioCtx: providedAudioCtx = null, onProgress, signal }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  const drawFrame = customDrawFrame || createFrameDrawer(width, height);
  const hasIntervals = Boolean(keptIntervals && keptIntervals.length);
  const initSrcT = hasIntervals ? mapOutTimeToSrcTime(0, keptIntervals) : 0;

  const mimeCandidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';

  const canvasStream = canvas.captureStream(24);
  const AC = window.AudioContext || window.webkitAudioContext;
  const ownsAudioCtx = !providedAudioCtx || providedAudioCtx.state === 'closed';
  const audioCtx = ownsAudioCtx ? new AC() : providedAudioCtx;
  try {
    if (typeof navigator !== 'undefined' && navigator.audioSession) {
      navigator.audioSession.type = 'playback';
    }
  } catch {}
  if (audioCtx.state !== 'running') {
    await audioCtx.resume().catch(() => {});
  }
  let audioSrc = null;
  let carrierSrc = null;
  let muteSinkGain = null;

  const tracks = [...canvasStream.getVideoTracks()];
  if (masterAudioBuffer && masterAudioBuffer.length > 0) {
    const dest = audioCtx.createMediaStreamDestination();
    // Continuous near-silent carrier keeps Safari AVAssetWriter audio track alive from t=0!
    const carrierBuf = audioCtx.createBuffer(2, Math.max(256, Math.round(audioCtx.sampleRate * 0.25)), audioCtx.sampleRate);
    carrierBuf.getChannelData(0)[0] = 1e-6;
    carrierSrc = audioCtx.createBufferSource();
    carrierSrc.buffer = carrierBuf;
    carrierSrc.loop = true;
    const carrierGain = audioCtx.createGain();
    carrierGain.gain.value = 0.00001;
    carrierSrc.connect(carrierGain);
    carrierGain.connect(dest);

    audioSrc = audioCtx.createBufferSource();
    audioSrc.buffer = masterAudioBuffer;
    audioSrc.connect(dest);

    // Dual-sink to audioCtx.destination at -100dB forces iOS WebKit's audio render thread to pull frames into dest!
    muteSinkGain = audioCtx.createGain();
    muteSinkGain.gain.value = 0.00001;
    audioSrc.connect(muteSinkGain);
    carrierGain.connect(muteSinkGain);
    muteSinkGain.connect(audioCtx.destination);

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

  await seekVideo(videoEl, initSrcT);
  videoEl.muted = true;
  videoEl.playbackRate = 1.0;
  drawFrame(ctx, videoEl, initSrcT, drawOpts);

  const recorded = await new Promise((resolve, reject) => {
    let rafId = 0;
    let stopped = false;

    const cleanup = () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      try { videoEl.pause(); } catch {}
      try { audioSrc?.stop(); } catch {}
      try { audioSrc?.disconnect(); } catch {}
      try { carrierSrc?.stop(); } catch {}
      try { carrierSrc?.disconnect(); } catch {}
      try { muteSinkGain?.disconnect(); } catch {}
      if (ownsAudioCtx) {
        try { audioCtx.close(); } catch {}
      }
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

    let startTick = performance.now();
    const srcDur = Number(drawOpts?.srcDurationSec || videoEl.duration || durationSec) || durationSec;
    const renderLoop = () => {
      if (stopped) return;
      const elapsed = (performance.now() - startTick) / 1000;
      let drawT;
      if (hasIntervals) {
        const targetSrcT = mapOutTimeToSrcTime(elapsed, keptIntervals);
        const clampedSrcT = Math.min(Math.max(0, (videoEl.duration || srcDur) - 0.04), targetSrcT);
        if (!videoEl.seeking && Math.abs((videoEl.currentTime || 0) - clampedSrcT) > 0.14) {
          try { videoEl.currentTime = clampedSrcT; } catch {}
        }
        drawT = targetSrcT;
      } else {
        drawT = videoEl.ended
          ? Math.max(srcDur, elapsed)
          : (videoEl.currentTime > 0 ? videoEl.currentTime : elapsed);
      }
      drawFrame(ctx, videoEl, drawT, drawOpts);
      const progressTime = hasIntervals ? elapsed : drawT;
      const pct = progressBase + Math.min(progressSpan, Math.round((progressTime / Math.max(0.5, durationSec)) * progressSpan));
      onProgress?.(pct, `📱 Đang ghi MP4 chuẩn Safari (${Math.min(progressTime, durationSec).toFixed(1)}s / ${durationSec.toFixed(1)}s — giữ sáng màn hình)...`);

      const doneSrcNoOutro = !hasIntervals && videoEl.ended && !drawOpts?.outroEnabled && elapsed >= Math.max(0.5, durationSec - 0.15);
      if (doneSrcNoOutro || progressTime >= durationSec - 0.04 || elapsed >= durationSec + 1.5) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    (async () => {
      try {
        if (audioCtx.state !== 'running') {
          await audioCtx.resume().catch(() => {});
        }
        // Start carrier + masterAudioBuffer slightly before MediaRecorder so Safari locks onto active PCM audio frames
        const tNow = audioCtx.currentTime;
        if (carrierSrc) carrierSrc.start(tNow);
        if (audioSrc) audioSrc.start(tNow + 0.03);
        await new Promise((res) => setTimeout(res, 45));
        if (stopped || signal?.aborted) return;
        await videoEl.play();
        if (stopped || signal?.aborted) return;
        startTick = performance.now();
        recorder.start(250);
        renderLoop();
      } catch (err) {
        cleanup();
        reject(new Error(`Safari chặn phát video tự động: ${err?.message || err}`));
      }
    })();
  });

  // Safari iOS MediaRecorder routinely drops MediaStreamAudioDestinationNode tracks (nb_streams=1 video-only MP4)!
  // Deterministically remux the H.264 video track + WASM AAC-LC audio track into a guaranteed 2-stream MP4!
  if (masterAudioBuffer && masterAudioBuffer.length > 0 && recorded.mimeType.includes('mp4') && typeof Mp4Muxer !== 'undefined') {
    try {
      const remuxed = await remuxMp4VideoWithAacAudio({
        mp4Blob: recorded.blob,
        audioBuffer: masterAudioBuffer,
        bitrateKbps: 128,
        onProgress,
        signal,
      });
      return {
        blob: remuxed.blob,
        mimeType: 'video/mp4',
        engineUsed: `Safari H.264 + ${remuxed.audioEngine}`,
      };
    } catch (remuxErr) {
      if (signal?.aborted || String(remuxErr?.message || '').includes('Đã hủy')) throw remuxErr;
      console.warn('MP4 AAC remux fallback to raw MediaRecorder blob:', remuxErr);
    }
  }
  return recorded;
}

/**
 * Main Export Entrypoint — Automatically chooses Tier 1 (WebCodecs) -> Tier 2 (Safari MP4)
 */
export async function exportVideoMp4({
  videoEl,
  sourceFile = null,
  masterAudioBuffer,
  durationSec,
  quality = 'auto',
  enginePreference = 'auto',
  drawOpts,
  keptIntervals = null,
  audioCtx = null,
  progressBase = 74,
  progressSpan = 24,
  onProgress,
  signal,
}) {
  await acquireWakeLock();
  try {
    const { width, height, bitrate } = computeExportSize(videoEl.videoWidth, videoEl.videoHeight, quality, Boolean(drawOpts?.canvas916), durationSec);
    const support = await checkWebCodecsSupport(width, height, bitrate, masterAudioBuffer?.sampleRate || 44100);

    if (enginePreference !== 'safari_mp4' && support.supported) {
      try {
        return await exportViaWebCodecs({
          videoEl,
          sourceFile,
          masterAudioBuffer,
          durationSec,
          width,
          height,
          bitrate,
          videoCodec: support.videoCodec,
          encoderConfig: support.encoderConfig,
          drawOpts,
          keptIntervals,
          progressBase,
          progressSpan,
          onProgress,
          signal,
        });
      } catch (wcErr) {
        if (signal?.aborted) throw wcErr;
        console.warn('WebCodecs failed, falling back to Safari MediaRecorder MP4:', wcErr);
        onProgress?.(progressBase, '🔄 Chuyển sang chế độ xuất MP4 tương thích Safari...');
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
      keptIntervals,
      progressBase,
      progressSpan: Math.max(10, progressSpan - 4),
      audioCtx,
      onProgress,
      signal,
    });
  } finally {
    await releaseWakeLock();
  }
}

/**
 * CapCut-Style Post-Production Exporter (100% Client-Side on iPhone Safari):
 *  - Multi-segment cuts & 0.1s anti-copyright micro-cuts with 8ms cosine audio crossfades
 *  - Horizontal Mirror (flips ONLY clean source video when recomposing so Vietnamese subtitles stay upright!)
 *  - Top & Bottom Crop (0..25% each, capped at 44% total)
 *  - Live-synced Subtitle Height/Size & Blur Box recomposition from clean source video!
 */
export async function exportPostEditedMp4({
  sourceVideoEl = null,
  resultVideoUrl,
  resultBlob,
  masterAudioBuffer = null,
  durationSec,
  cuts = [],
  mirrorH = false,
  cropTopPct = 0,
  cropBottomPct = 0,
  recomposeFromSource = false,
  quality = 'auto',
  enginePreference = 'auto',
  drawOpts = null,
  audioCtx = null,
  onProgress,
  signal,
}) {
  await acquireWakeLock();
  let tempVideo = null;
  try {
    const totalSrcDur = Math.max(0.4, Number(durationSec) || 1);
    const { keeps, outDurationSec } = computeKeptIntervals(totalSrcDur, cuts);
    if (!keeps.length || outDurationSec < 0.35) {
      throw new Error('Bạn đã cắt gần hết video (cần giữ lại ít nhất 0.4 giây)!');
    }

    const cTop = Math.max(0, Math.min(25, Number(cropTopPct) || 0));
    const cBot = Math.max(0, Math.min(25, Number(cropBottomPct) || 0));
    const cSum = cTop + cBot;
    const cScale = cSum > 44 ? (44 / cSum) : 1;
    const cropTop = (cTop * cScale) / 100;
    const cropBot = (cBot * cScale) / 100;

    onProgress?.(10, '🎧 Đang chuẩn bị & cắt ghép âm thanh chuẩn từng mili-giây...');
    let srcAudio = masterAudioBuffer;
    if (!srcAudio && resultBlob) {
      srcAudio = await decodeMediaAudio(resultBlob);
    }
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    const slicedAudio = srcAudio ? sliceAudioBufferByIntervals(srcAudio, keeps, outDurationSec) : null;

    let targetVideoEl = sourceVideoEl;
    let width = 720;
    let height = 1280;
    let bitrate = 3_400_000;
    let effectiveDrawOpts = drawOpts;
    let customDrawFrame = null;

    if (recomposeFromSource && sourceVideoEl && drawOpts) {
      const base = computeExportSize(sourceVideoEl.videoWidth, sourceVideoEl.videoHeight, quality, Boolean(drawOpts.canvas916));
      width = base.width;
      height = align16(Math.round(base.height * (1 - cropTop - cropBot)));
      bitrate = base.bitrate;
      effectiveDrawOpts = {
        ...drawOpts,
        cropTopPct: cTop * cScale,
        cropBottomPct: cBot * cScale,
      };
    } else {
      // Load rendered result video into a detached hidden video element for direct edit
      tempVideo = document.createElement('video');
      tempVideo.muted = true;
      tempVideo.playsInline = true;
      tempVideo.setAttribute('webkit-playsinline', '');
      tempVideo.preload = 'auto';
      tempVideo.src = resultVideoUrl;
      tempVideo.load();
      await new Promise((resolve, reject) => {
        const ok = () => { tempVideo.removeEventListener('error', err); resolve(); };
        const err = () => { tempVideo.removeEventListener('loadedmetadata', ok); reject(new Error('Không tải được video thành phẩm để cắt sửa.')); };
        tempVideo.addEventListener('loadedmetadata', ok, { once: true });
        tempVideo.addEventListener('error', err, { once: true });
      });
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');

      targetVideoEl = tempVideo;
      const rawW = tempVideo.videoWidth || 720;
      const rawH = tempVideo.videoHeight || 1280;
      const base = computeExportSize(rawW, rawH, quality, false);
      width = base.width;
      height = align16(Math.round(base.height * (1 - cropTop - cropBot)));
      bitrate = base.bitrate;

      customDrawFrame = (ctx, vid) => {
        const vw = vid.videoWidth || rawW;
        const vh = vid.videoHeight || rawH;
        const sy = Math.round(vh * cropTop);
        const sh = Math.max(16, Math.round(vh * (1 - cropTop - cropBot)));
        ctx.save();
        ctx.clearRect(0, 0, width, height);
        if (mirrorH) {
          ctx.translate(width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(vid, 0, sy, vw, sh, 0, 0, width, height);
        ctx.restore();
      };
      effectiveDrawOpts = { srcDurationSec: totalSrcDur, outroEnabled: false };
    }

    onProgress?.(22, '🎬 Đang xuất bản hậu kỳ MP4...');
    const support = await checkWebCodecsSupport(width, height, bitrate, slicedAudio?.sampleRate || 48000);
    let res;
    if (enginePreference !== 'safari_mp4' && support.supported) {
      try {
        res = await exportViaWebCodecs({
          videoEl: targetVideoEl,
          masterAudioBuffer: slicedAudio,
          durationSec: outDurationSec,
          width,
          height,
          bitrate,
          videoCodec: support.videoCodec,
          encoderConfig: support.encoderConfig,
          drawOpts: effectiveDrawOpts,
          keptIntervals: keeps,
          customDrawFrame,
          progressBase: 24,
          progressSpan: 72,
          onProgress,
          signal,
        });
      } catch (wcErr) {
        if (signal?.aborted) throw wcErr;
        console.warn('Post-edit WebCodecs fallback to Safari MediaRecorder:', wcErr);
        onProgress?.(24, '🔄 Chuyển sang bộ xuất hậu kỳ chuẩn Safari...');
      }
    }
    if (!res) {
      res = await exportViaMediaRecorder({
        videoEl: targetVideoEl,
        masterAudioBuffer: slicedAudio,
        durationSec: outDurationSec,
        width,
        height,
        bitrate,
        drawOpts: effectiveDrawOpts,
        keptIntervals: keeps,
        customDrawFrame,
        progressBase: 24,
        progressSpan: 64,
        audioCtx,
        onProgress,
        signal,
      });
    }

    onProgress?.(100, '✅ Xuất hậu kỳ xong!');
    return { ...res, durationSec: outDurationSec };
  } finally {
    if (tempVideo) {
      try { tempVideo.pause(); tempVideo.removeAttribute('src'); tempVideo.load(); } catch {}
    }
    await releaseWakeLock();
  }
}
