/**
 * SRT Parser, Formatter, Compactor & Canvas Vietnamese Text Wrapper
 */

export function parseTimeToSec(str) {
  const m = String(str || '').trim().match(/(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/);
  if (!m) return 0;
  const h = Number(m[1]) || 0;
  const min = Number(m[2]) || 0;
  const s = Number(m[3]) || 0;
  const ms = Number(m[4].padEnd(3, '0')) || 0;
  return h * 3600 + min * 60 + s + ms / 1000;
}

export function formatSecToSrt(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const totalMs = Math.round(safe * 1000);
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const s = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function parseSrt(raw) {
  const text = String(raw || '')
    .replace(/\uFEFF/g, '')
    .replace(/```(?:srt|text|json)?/gi, '')
    .replace(/```/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!text) return [];

  const blocks = text.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    let timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const parts = lines[timeIdx].split('-->');
    if (parts.length < 2) continue;
    const start = parseTimeToSec(parts[0]);
    const end = Math.max(start + 0.25, parseTimeToSec(parts[1]));
    const body = lines.slice(timeIdx + 1).join('\n').trim();
    if (!body) continue;
    cues.push({ start, end, text: body });
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
}

export function formatSrt(cues) {
  return (cues || [])
    .filter((c) => c && String(c.text || '').trim())
    .map((c, idx) => `${idx + 1}\n${formatSecToSrt(c.start)} --> ${formatSecToSrt(c.end)}\n${String(c.text).trim()}`)
    .join('\n\n');
}

export function compactCues(cues, maxLines = 2, portrait = true) {
  const maxCharsPerLine = portrait ? 24 : 38;
  const maxCharsTotal = Math.max(18, maxLines * maxCharsPerLine);
  const out = [];

  for (const cue of cues || []) {
    const clean = String(cue.text || '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const dur = Math.max(0.3, cue.end - cue.start);

    if (clean.length <= maxCharsTotal || dur < 1.3) {
      out.push({ start: cue.start, end: cue.end, text: clean });
      continue;
    }

    const words = clean.split(' ');
    const chunks = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (next.length > maxCharsTotal && cur) {
        chunks.push(cur);
        cur = w;
      } else {
        cur = next;
      }
    }
    if (cur) chunks.push(cur);

    const totalLen = chunks.reduce((a, b) => a + b.length, 0) || 1;
    let cursor = cue.start;
    for (let i = 0; i < chunks.length; i++) {
      const share = (chunks[i].length / totalLen) * dur;
      const segEnd = i === chunks.length - 1 ? cue.end : Math.min(cue.end, cursor + Math.max(0.45, share));
      out.push({ start: cursor, end: Math.max(cursor + 0.25, segEnd), text: chunks[i] });
      cursor = segEnd;
    }
  }
  return out;
}

export function wrapCanvasLines(ctx, text, maxWidth, maxLines = 2) {
  const paragraphs = String(text || '').split('\n');
  const lines = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  if (lines.length <= maxLines) return lines;
  const trimmed = lines.slice(0, maxLines);
  const rest = lines.slice(maxLines).join(' ');
  trimmed[maxLines - 1] = `${trimmed[maxLines - 1]} ${rest}`.trim();
  while (trimmed[maxLines - 1].length > 6 && ctx.measureText(trimmed[maxLines - 1] + '…').width > maxWidth) {
    trimmed[maxLines - 1] = trimmed[maxLines - 1].slice(0, -1).trimEnd();
  }
  trimmed[maxLines - 1] += '…';
  return trimmed;
}

export function findActiveCue(cues, timeSec) {
  if (!cues || !cues.length) return null;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (timeSec >= c.start && timeSec <= c.end) return c;
  }
  return null;
}
