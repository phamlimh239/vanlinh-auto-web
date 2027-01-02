/**
 * SRT Parser, Formatter, Compactor & Canvas Vietnamese Text Wrapper (v8.0.5)
 */
import { stripSfxTags } from './sfx-engine.js?v=805';
import { parseHighlightMask, serializeHighlightMask, remarkChunkWithMask, finalSanitizeTts } from './viral-subtitles.js?v=805';

const SPEAKER_PREFIX_RE = /^\s*(?:\*{1,2})?\s*(?:\[\s*(M|F|Nam|Nữ|Nu|Male|Female)\s*\]|\(\s*(M|F|Nam|Nữ|Nu|Male|Female)\s*\))\s*:?\s*(?:\*{1,2})?\s*/i;

export function extractSpeakerTag(raw) {
  const s = String(raw || '');
  const m = s.match(SPEAKER_PREFIX_RE);
  if (!m) return { speaker: '', text: s.trim() };
  const token = (m[1] || m[2] || '').toLowerCase();
  const speaker = (token === 'm' || token === 'nam' || token === 'male') ? 'M' : 'F';
  return { speaker, text: s.slice(m[0].length).trim() };
}

export function stripSpeakerTag(raw) {
  return extractSpeakerTag(raw).text;
}

export function stripAllMetaTags(raw) {
  return finalSanitizeTts(extractSpeakerTag(raw).text);
}

export function parseTimeToSec(str) {
  const s = String(str || '').trim();
  if (!s) return 0;
  // 1. HH:MM:SS[,. :]mmm (standard SRT / VTT / Gemini colon-ms)
  let m = s.match(/(\d{1,2}):(\d{2}):(\d{2})[,.:](\d{1,3})/);
  if (m) {
    const h = Number(m[1]) || 0;
    const min = Number(m[2]) || 0;
    const sec = Number(m[3]) || 0;
    const ms = Number(m[4].padEnd(3, '0')) || 0;
    return h * 3600 + min * 60 + sec + ms / 1000;
  }
  // 2. MM:SS[,. :]mmm (very common Gemini short timestamp format!)
  m = s.match(/(\d{1,3}):(\d{2})[,.:](\d{1,3})/);
  if (m) {
    const min = Number(m[1]) || 0;
    const sec = Number(m[2]) || 0;
    const ms = Number(m[3].padEnd(3, '0')) || 0;
    return min * 60 + sec + ms / 1000;
  }
  // 3. HH:MM:SS (without ms)
  m = s.match(/(\d{1,2}):(\d{2}):(\d{2})\b/);
  if (m) {
    return (Number(m[1]) || 0) * 3600 + (Number(m[2]) || 0) * 60 + (Number(m[3]) || 0);
  }
  // 4. MM:SS (without ms)
  m = s.match(/(\d{1,3}):(\d{2})\b/);
  if (m) {
    return (Number(m[1]) || 0) * 60 + (Number(m[2]) || 0);
  }
  return 0;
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
    .replace(/```(?:srt|vtt|text|json)?/gi, '')
    .replace(/```/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!text) return [];

  // Line-by-line parser handles BOTH standard double-newline SRT and single-newline LLM output cleanly!
  const rawLines = text.split('\n');
  const cues = [];
  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i].trim();
    if (!line || !line.includes('-->')) {
      i++;
      continue;
    }
    const parts = line.split('-->');
    if (parts.length < 2) {
      i++;
      continue;
    }
    const start = parseTimeToSec(parts[0]);
    const parsedEnd = parseTimeToSec(parts[1]);
    const end = Math.max(start + 0.25, parsedEnd);
    i++;
    const bodyLines = [];
    while (i < rawLines.length) {
      const cur = rawLines[i].trim();
      if (!cur) {
        i++;
        break;
      }
      if (cur.includes('-->')) break;
      // If this line is a pure cue index followed immediately by a timestamp line, stop here!
      if (/^\d{1,5}$/.test(cur) && i + 1 < rawLines.length && rawLines[i + 1].includes('-->')) {
        break;
      }
      bodyLines.push(cur);
      i++;
    }
    const body = bodyLines.join('\n').trim();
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
  const maxCharsPerLine = portrait ? 28 : 44;
  const maxCharsTotal = Math.max(24, maxLines * maxCharsPerLine);
  const out = [];

  function splitBalancedVietnamese(text, limit) {
    const words = text.split(' ').filter(Boolean);
    if (text.length <= limit || words.length <= 7) return [text];

    // 1. Prefer splitting cleanly at natural punctuation (, ; . ! ? —) near the middle so clauses never break mid-phrase!
    const numParts = Math.max(2, Math.ceil(text.length / limit));
    if (numParts === 2) {
      const targetMid = text.length * 0.52;
      let bestSplitWord = -1;
      let bestDist = Infinity;
      let accLen = 0;
      for (let i = 0; i < words.length - 1; i++) {
        accLen += (i > 0 ? 1 : 0) + words[i].length;
        const leftWords = i + 1;
        const rightWords = words.length - leftWords;
        if (leftWords < 4 || rightWords < 4) continue;
        if (/[,;:.!?—–]$/.test(words[i])) {
          const dist = Math.abs(accLen - targetMid);
          if (dist < bestDist && accLen <= limit * 1.18 && (text.length - accLen) <= limit * 1.18) {
            bestDist = dist;
            bestSplitWord = i + 1;
          }
        }
      }
      if (bestSplitWord > 0) {
        return [
          words.slice(0, bestSplitWord).join(' '),
          words.slice(bestSplitWord).join(' '),
        ];
      }
      // 2. No punctuation: split evenly near midpoint (NEVER leave a 1-3 word orphan tail!)
      const midWord = Math.round(words.length / 2);
      if (midWord >= 4 && words.length - midWord >= 4) {
        return [
          words.slice(0, midWord).join(' '),
          words.slice(midWord).join(' '),
        ];
      }
      return [text];
    }

    // 3+ parts: distribute words evenly across numParts, snapping to punctuation when within ±2 words
    const chunks = [];
    let cursor = 0;
    for (let p = 0; p < numParts; p++) {
      if (p === numParts - 1) {
        const rest = words.slice(cursor).join(' ');
        if (rest) chunks.push(rest);
        break;
      }
      const remainingWords = words.length - cursor;
      const remainingParts = numParts - p;
      const idealCount = Math.round(remainingWords / remainingParts);
      let cut = cursor + idealCount;
      // Snap to nearby punctuation within ±2 words without creating <4-word chunks
      for (let d = 0; d <= 2; d++) {
        const c1 = cut - d;
        const c2 = cut + d;
        if (c1 - cursor >= 4 && words.length - c1 >= 4 && /[,;:.!?—–]$/.test(words[c1 - 1])) { cut = c1; break; }
        if (d > 0 && c2 - cursor >= 4 && words.length - c2 >= 4 && /[,;:.!?—–]$/.test(words[c2 - 1])) { cut = c2; break; }
      }
      cut = Math.max(cursor + 4, Math.min(words.length - 4, cut));
      if (cut <= cursor || cut >= words.length) {
        chunks.push(words.slice(cursor).join(' '));
        break;
      }
      chunks.push(words.slice(cursor, cut).join(' '));
      cursor = cut;
    }

    // Safety guard: never leave an orphan tail < 4 words
    if (chunks.length >= 2 && chunks[chunks.length - 1].split(' ').length < 4) {
      const tail = chunks.pop();
      chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${tail}`;
    }
    return chunks.filter(Boolean);
  }

  for (const cue of cues || []) {
    const rawClean = String(cue.text || '').replace(/\s+/g, ' ').trim();
    if (!rawClean) continue;
    const { speaker, text: afterSpk } = extractSpeakerTag(rawClean);
    const spkPrefix = speaker ? `[${speaker}] ` : '';
    // v8.0.5: Parse {{...}} on the WHOLE sentence FIRST (strip SFX + braces), chunk clean text ONLY,
    // then re-mark each chunk with balanced {{...}} so highlight spans continuously across 2 frames!
    const parsed = parseHighlightMask(stripSfxTags(afterSpk, { keepNewlines: false }), { keepNewlines: false });
    const clean = parsed.text;
    if (!clean) continue;
    const orig = String(cue.orig || '').trim();
    const sfx = cue.sfx || '';
    const dur = Math.max(0.3, cue.end - cue.start);

    if (clean.length <= maxCharsTotal || dur < 1.9) {
      out.push({
        start: cue.start,
        end: cue.end,
        text: spkPrefix + serializeHighlightMask(clean, parsed.mask),
        orig,
        ...(sfx ? { sfx } : {}),
      });
      continue;
    }

    const chunks = splitBalancedVietnamese(clean, maxCharsTotal);
    if (chunks.length <= 1) {
      out.push({
        start: cue.start,
        end: cue.end,
        text: spkPrefix + serializeHighlightMask(clean, parsed.mask),
        orig,
        ...(sfx ? { sfx } : {}),
      });
      continue;
    }

    const totalLen = chunks.reduce((a, b) => a + b.length, 0) || 1;
    let cursor = cue.start;
    const maskCursor = { idx: 0 };
    for (let i = 0; i < chunks.length; i++) {
      const remChunks = chunks.length - i;
      const remDur = Math.max(0.12, cue.end - cursor);
      const share = (chunks[i].length / totalLen) * dur;
      const maxAllowed = Math.max(0.15, remDur - (remChunks - 1) * 0.35);
      const minFloor = Math.min(0.55, maxAllowed);
      const segEnd = i === chunks.length - 1
        ? cue.end
        : Math.min(cue.end - 0.05, cursor + Math.max(minFloor, Math.min(maxAllowed, share)));
      const markedChunk = remarkChunkWithMask(chunks[i], parsed, maskCursor);
      out.push({
        start: cursor,
        end: Math.max(cursor + 0.12, Math.min(cue.end, segEnd)),
        text: spkPrefix + markedChunk,
        orig,
        ...(i === 0 && sfx ? { sfx } : {}),
      });
      cursor = Math.min(cue.end, segEnd);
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
  let fallback = null;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (timeSec >= c.start && timeSec < c.end) return c;
    if (timeSec >= c.start && timeSec <= c.end) fallback = c;
  }
  return fallback;
}
