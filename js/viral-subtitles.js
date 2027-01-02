/**
 * Van Linh AuTo v8.0.5 — Kho Phụ Đề Viral 2027 (Pillar 1)
 * 8 One-Tap Animated Subtitle Templates + AI Keyword Highlighting {{...}} + Auto-Emoji
 * + Spring Pop-In Word Animation on Canvas (quantized for 85%+ bitmap cache hit rate!).
 */

import { stripSfxTags } from './sfx-engine.js?v=805';

export const VIRAL_SUB_TEMPLATES = [
  {
    id: 'classic',
    name: 'Chuẩn Classic',
    badge: 'Tùy chỉnh',
    previewBg: 'linear-gradient(135deg,#1e293b,#0f172a)',
    previewColor: '#ffffff',
    font: null, // Uses user's selected subFont
    textColor: null,
    activeColor: null,
    keywordColor: '#FFE600',
    strokeColor: '#000000',
    strokeScale: 0.16,
    uppercase: false,
    bounce: false,
    bgStyle: 'auto', // respects opts.subBg
  },
  {
    id: 'hormozi',
    name: 'Hormozi Pop',
    badge: '🔥 Hot',
    previewBg: 'linear-gradient(135deg,#052e16,#14532d)',
    previewColor: '#22FF88',
    font: 'Be Vietnam Pro Black',
    textColor: '#FFFFFF',
    activeColor: '#22FF88',
    keywordColor: '#FFE600',
    strokeColor: '#000000',
    strokeScale: 0.22,
    hardShadow: { x: 0, y: 5, color: 'rgba(0,0,0,0.92)' },
    uppercase: true,
    bounce: true,
    popScale: 1.18,
    bgStyle: 'none',
  },
  {
    id: 'mrbeast',
    name: 'MrBeast Punch',
    badge: '⚡ Triệu view',
    previewBg: 'linear-gradient(135deg,#450a0a,#991b1b)',
    previewColor: '#FDE047',
    font: 'Be Vietnam Pro Black',
    textColor: '#FFFFFF',
    activeColor: '#FDE047',
    keywordColor: '#FF4D4D',
    strokeColor: '#000000',
    strokeScale: 0.24,
    hardShadow: { x: 3, y: 6, color: 'rgba(0,0,0,0.96)' },
    uppercase: true,
    bounce: true,
    popScale: 1.22,
    bgStyle: 'none',
  },
  {
    id: 'neon_cyber',
    name: 'Neon Cyber',
    badge: '✨ 2027',
    previewBg: 'linear-gradient(135deg,#1e1b4b,#581c87)',
    previewColor: '#38BDF8',
    font: 'Be Vietnam Pro ExtraBold',
    textColor: '#F8FAFC',
    activeColor: '#38BDF8',
    keywordColor: '#FF2E93',
    strokeColor: '#090D1F',
    strokeScale: 0.16,
    glowColor: 'rgba(56,189,248,0.88)',
    keywordGlow: 'rgba(255,46,147,0.95)',
    uppercase: false,
    bounce: true,
    popScale: 1.14,
    bgStyle: 'cyber_pill',
  },
  {
    id: 'cinema',
    name: 'Cinema Phim',
    badge: '🎬 Điện ảnh',
    previewBg: 'linear-gradient(135deg,#18181b,#27272a)',
    previewColor: '#FDE68A',
    font: 'Be Vietnam Pro Bold',
    textColor: '#F8FAFC',
    activeColor: '#FDE047',
    keywordColor: '#FBBF24',
    strokeColor: 'rgba(0,0,0,0.88)',
    strokeScale: 0.11,
    uppercase: false,
    bounce: false,
    bgStyle: 'cinema_band',
  },
  {
    id: 'comic_autocap',
    name: 'Comic AutoCap',
    badge: '😂 Hài hước',
    previewBg: 'linear-gradient(135deg,#78350f,#d97706)',
    previewColor: '#FEF08A',
    font: 'Bangers',
    textColor: '#FFFBEB',
    activeColor: '#FFE600',
    keywordColor: '#FF3B30',
    strokeColor: '#111827',
    strokeScale: 0.22,
    hardShadow: { x: 4, y: 4, color: '#000000' },
    tiltDeg: -1.8,
    uppercase: true,
    bounce: true,
    popScale: 1.18,
    bgStyle: 'comic_box',
  },
  {
    id: 'breaking_news',
    name: 'Breaking News',
    badge: '📰 Tin nóng',
    previewBg: 'linear-gradient(135deg,#7f1d1d,#dc2626)',
    previewColor: '#FFFFFF',
    font: 'Be Vietnam Pro ExtraBold',
    textColor: '#FFFFFF',
    activeColor: '#FEF08A',
    keywordColor: '#FFE600',
    strokeColor: '#0F172A',
    strokeScale: 0.12,
    uppercase: false,
    bounce: false,
    bgStyle: 'news_bar',
  },
  {
    id: 'minimal_luxury',
    name: 'Minimal Luxury',
    badge: '💎 Sang chảnh',
    previewBg: 'linear-gradient(135deg,#0f172a,#334155)',
    previewColor: '#E2E8F0',
    font: 'Be Vietnam Pro Bold',
    textColor: '#FFFFFF',
    activeColor: '#FDE68A',
    keywordColor: '#38BDF8',
    strokeColor: 'rgba(0,0,0,0.45)',
    strokeScale: 0.08,
    uppercase: false,
    bounce: true,
    popScale: 1.09,
    bgStyle: 'glass_pill',
  },
];

export const VIRAL_TEMPLATE_MAP = Object.fromEntries(VIRAL_SUB_TEMPLATES.map((t) => [t.id, t]));

export function getViralTemplate(id) {
  return VIRAL_TEMPLATE_MAP[id] || VIRAL_TEMPLATE_MAP.classic;
}

/**
 * v8.0.5: Parse {{...}} highlight markers on a WHOLE sentence BEFORE chunking/splitting.
 * Returns { text, mask, hasHighlight } where `text` has ZERO braces and `mask[i]` is true
 * iff character `i` belongs to a valid balanced {{...}} pair. Unmatched/nested braces are dropped.
 */
export function parseHighlightMask(raw, { keepNewlines = false } = {}) {
  const s = String(raw || '').replace(/\r/g, '');
  const n = s.length;
  const pairOf = new Int32Array(n).fill(-1);
  const isMarker = new Uint8Array(n);
  let pairId = 0;
  let i = 0;
  while (i < n - 1) {
    if (s[i] === '{' && s[i + 1] === '{') {
      let open = i;
      while (open + 2 < n && s[open + 2] === '{') open++;
      const close = s.indexOf('}}', open + 2);
      const nextOpen = s.indexOf('{{', open + 2);
      const ok = close > open + 2
        && (nextOpen < 0 || close < nextOpen)
        && (close - (open + 2)) <= 80
        && s.slice(open + 2, close).trim().length > 0;
      if (ok) {
        isMarker[open] = 1;
        isMarker[open + 1] = 1;
        for (let k = open + 2; k < close; k++) pairOf[k] = pairId;
        isMarker[close] = 1;
        isMarker[close + 1] = 1;
        pairId++;
        i = close + 2;
        continue;
      }
      i = open + 2;
      continue;
    }
    i++;
  }

  let out = '';
  const outPair = [];
  let pendingSep = 0; // 0 none, 1 space, 2 newline
  for (let k = 0; k < n; k++) {
    const c = s[k];
    if (isMarker[k] || c === '{' || c === '}') continue;
    if (/\s/.test(c) || c === '\u00A0') {
      if (keepNewlines && c === '\n') pendingSep = 2;
      else if (pendingSep === 0) pendingSep = 1;
      continue;
    }
    if (pendingSep !== 0 && out.length > 0) {
      out += (pendingSep === 2 ? '\n' : ' ');
      const prevPair = outPair.length ? outPair[outPair.length - 1] : -1;
      outPair.push(prevPair >= 0 && prevPair === pairOf[k] ? prevPair : -1);
    }
    pendingSep = 0;
    out += c;
    outPair.push(pairOf[k]);
  }
  const mask = outPair.map((p) => p >= 0);
  return { text: out, mask, hasHighlight: mask.some(Boolean) };
}

/**
 * Re-emit clean text with BALANCED {{...}} around highlighted runs (never wraps leading/trailing spaces).
 */
export function serializeHighlightMask(text, mask) {
  const s = String(text || '');
  if (!mask || !mask.length) return s;
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (!mask[i]) { out += s[i++]; continue; }
    let start = i;
    while (i < s.length && mask[i]) i++;
    let end = i;
    while (start < end && /\s/.test(s[start])) out += s[start++];
    let trail = end;
    while (trail > start && /\s/.test(s[trail - 1])) trail--;
    if (trail > start) out += `{{${s.slice(start, trail)}}}`;
    out += s.slice(trail, end);
  }
  return out;
}

/**
 * Map a display chunk (slice of parsed.text) back onto parsed.mask so highlights stay continuous across 2 frames.
 */
export function remarkChunkWithMask(chunk, parsed, cursorObj) {
  const s = String(chunk || '');
  if (!s) return '';
  const src = parsed.text;
  const srcMask = parsed.mask;
  const m = new Array(s.length).fill(false);
  let p = cursorObj.idx || 0;
  for (let k = 0; k < s.length; k++) {
    if (/\s/.test(s[k])) continue;
    while (p < src.length && /\s/.test(src[p])) p++;
    if (p < src.length) {
      m[k] = Boolean(srcMask[p]);
      p++;
    }
  }
  for (let k = 0; k < s.length; k++) {
    if (!/\s/.test(s[k])) continue;
    let a = k - 1;
    while (a >= 0 && /\s/.test(s[a])) a--;
    let b = k + 1;
    while (b < s.length && /\s/.test(s[b])) b++;
    m[k] = a >= 0 && b < s.length && m[a] && m[b];
  }
  cursorObj.idx = p;
  return serializeHighlightMask(s, m);
}

/** Repair broken highlight markers ("{{53" -> "53", "a {{b}} c}}" -> "a {{b}} c"). */
export function normalizeHighlightMarkers(raw, { keepNewlines = false } = {}) {
  const parsed = parseHighlightMask(raw, { keepNewlines });
  return serializeHighlightMask(parsed.text, parsed.mask);
}

/**
 * Final guard before Canvas/GPU drawing: strips ALL [SFX...] tags (including unclosed/unknown),
 * strips ALL leftover {{ / }} / { / }, normalizes whitespace and trims cleanly.
 */
export function finalSanitizeSubtitle(raw, { keepNewlines = false } = {}) {
  let t = stripSfxTags(String(raw || ''), { keepNewlines }).replace(/[{}]+/g, '');
  if (keepNewlines) {
    return t.replace(/\r/g, '').replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n+ */g, '\n').trim();
  }
  return t.replace(/\s+/g, ' ').trim();
}

/**
 * v8.0.5: Normalize tricky tech/slang/unit tokens right before Vietnamese Edge-TTS synthesis
 * (never changes on-screen subtitles!) so Hoài My / Nam Minh pronounce them naturally.
 */
export function normalizeVietnameseTtsSpeech(raw) {
  return String(raw || '')
    .replace(/\bion\s+oxy\b/gi, 'i ông ô xi')
    .replace(/\bion\b/gi, 'i ông')
    .replace(/\boxy\b/gi, 'ô xi')
    .replace(/(\d+)\s*pro\b/gi, '$1 bờ rô')
    .replace(/\bpro\b/gi, 'bờ rô')
    .replace(/\bok\b/gi, 'ô kê')
    .replace(/\bvip\b/gi, 'víp')
    .replace(/(?<!\d)666\s+(luôn|thật|quá|nhỉ|nhé|đỉnh|ơi)(?!\p{L})/giu, 'đỉnh quá $1')
    .replace(/(?<!\d)666(?!\d)/g, 'quá đỉnh')
    .replace(/(\d+)\s*kg\b/gi, '$1 ki lô gam')
    .replace(/(\d+)\s*km\b/gi, '$1 ki lô mét')
    .replace(/(\d+)\s*cm\b/gi, '$1 xen ti mét')
    .replace(/(\d+)\s*mm\b/gi, '$1 mi li mét')
    .replace(/(\d+)\s*ml\b/gi, '$1 mi li lít')
    .replace(/(\d+)\s*g\b/gi, '$1 gam')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Final guard before TTS synthesis: strips ALL [SFX...] (even malformed), ALL { / }, normalizes VN phonetics.
 */
export function finalSanitizeTts(raw) {
  const base = stripSfxTags(String(raw || ''), { keepNewlines: false })
    .replace(/[{}]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return normalizeVietnameseTtsSpeech(base);
}

/**
 * Strip {{keyword}} highlight wrappers AND any stray broken braces cleanly (used for TTS & plain SRT export).
 */
export function stripHighlightMarkers(raw) {
  return String(raw || '').replace(/\{\{([^}]{1,80})\}\}/g, '$1').replace(/[{}]+/g, '');
}

export function buildViralPromptInstruction({ highlightKeywords = false, autoEmoji = false } = {}) {
  const parts = [];
  if (highlightKeywords) {
    parts.push(
      `NHẤN MẠNH TỪ KHÓA VIRAL: CHỈ ở 15–25% câu thực sự cao trào hoặc có con số quan trọng, bọc 1 cụm từ đắt giá nhất (1–3 từ) trong cặp {{...}} mở VÀ đóng trọn vẹn trên CÙNG một dòng (VD: "Anh ta tiêu {{53 tệ}} mà vui cả tối!"). KHÔNG bọc đại từ hay từ phổ thông (như {{anh}}, {{em}}, {{vất vả}}, {{về trước}}), TUYỆT ĐỐI KHÔNG tạo thẻ cụt kiểu "{{53" hay "tệ}}", không lồng nhau.`
    );
  }
  if (autoEmoji) {
    parts.push(
      `AUTO-EMOJI NGỮ CẢNH: Có thể thêm tối đa 1 emoji ngắn gọn ở cuối các câu cực kỳ cảm xúc/hài/sốc (VD: 😱, 😂, 🔥, 💰, 💔), KHÔNG thêm ở mọi câu.`
    );
  }
  return parts.length ? `${parts.join('\n')}\n` : '';
}

// High-impact Vietnamese keywords automatically highlighted when AI didn't emit {{...}} markers
const AUTO_KEYWORD_RE = /^(?:bất\s+ngờ|sốc|toang|bí\s+mật|sự\s+thật|kinh\s+hoàng|triệu|tỷ|tỷ\s+phú|khổng\s+lồ|đỉnh\s+cao|thảm\s+họa|phản\s+bội|trả\s+thù|lật\s+kèo|bẻ\s+lái|không\s+thể\s+tin|nguy\s+hiểm|tuyệt\s+đối|điên\s+rồ|siêu\s+phẩm|vô\s+địch|huyền\s+thoại|chết\s+lặng|sụp\s+đổ|chấn\s+động|đánh\s+đổi|sống\s+còn|\d+(?:[.,]\d+)?(?:\s*(?:tỷ|triệu|nghìn|k|%|năm|giây|phút|lần|đô|tuổi|tệ))?)$/iu;

function makeEmojiRe(wordsPipe) {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${wordsPipe.replace(/ /g, '\\s+')})(?![\\p{L}\\p{N}])`, 'iu');
}

const AUTO_EMOJI_RULES = [
  { emoji: '😱', re: makeEmojiRe('sốc|kinh hoàng|không thể tin|rùng mình|hoảng hồn|chết lặng|bất ngờ') },
  { emoji: '😂', re: makeEmojiRe('cười xỉu|buồn cười|tấu hài|quê độ|hài quá|chịu luôn|ảo thật đấy') },
  { emoji: '💰', re: makeEmojiRe('tỷ phú|triệu đô|tiền tỷ|giàu to|trúng số|kiếm tiền|lãi khủng') },
  { emoji: '🔥', re: makeEmojiRe('đỉnh cao|siêu phẩm|cực phẩm|bùng nổ|cháy quá|bá đạo|vô địch') },
  { emoji: '💔', re: makeEmojiRe('phản bội|tan vỡ|đau lòng|chia tay|khóc nức nở|bỏ rơi') },
  { emoji: '⚡', re: makeEmojiRe('lật kèo|bẻ lái|phản đòn|tấn công|đột kích|vả mặt') },
  { emoji: '🤫', re: makeEmojiRe('bí mật|sự thật là|ẩn giấu|không ai biết|âm mưu') },
  { emoji: '⚠️', re: makeEmojiRe('nguy hiểm|cảnh báo|toang rồi|thảm họa|chết người') },
];

function hasEmojiAlready(text) {
  return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text);
}

export function maybeAppendContextualEmoji(text, enabled) {
  const s = String(text || '').trim();
  if (!enabled || !s || hasEmojiAlready(s)) return s;
  for (const r of AUTO_EMOJI_RULES) {
    if (r.re.test(s)) return `${s} ${r.emoji}`;
  }
  return s;
}

/**
 * Parse a cue text (which may contain {{keyword}} markers) into word tokens:
 * [{ text, raw, isKeyword, isEmoji }]
 * v8.0.5: Uses whole-sentence parseHighlightMask + finalSanitizeSubtitle guard so broken
 * braces ("{{53") and malformed SFX tags ("[SFX:boom", "[SFX:sai_id]") NEVER render on Canvas.
 */
export function tokenizeViralText(rawText, { highlightKeywords = true, autoEmoji = false, uppercase = false } = {}) {
  const noSfx = stripSfxTags(String(rawText || ''), { keepNewlines: false });
  const parsed = parseHighlightMask(noSfx, { keepNewlines: false });
  const cleanText = parsed.text;
  const mask = parsed.mask;
  const hasExplicit = parsed.hasHighlight;

  const tokens = [];
  const wordRe = /\S+/g;
  let wm;
  while ((wm = wordRe.exec(cleanText)) !== null) {
    const rawWord = finalSanitizeSubtitle(wm[0]);
    if (!rawWord) continue;
    let wordHi = false;
    for (let k = wm.index; k < wm.index + wm[0].length; k++) {
      if (mask[k]) { wordHi = true; break; }
    }
    const disp = uppercase ? rawWord.toUpperCase() : rawWord;
    const isEmoji = /^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]+$/u.test(rawWord);
    tokens.push({
      text: disp,
      raw: rawWord,
      isKeyword: Boolean(highlightKeywords && wordHi && !isEmoji),
      isEmoji,
    });
  }

  // If no explicit {{...}} was provided by AI, auto-highlight max 2 high-impact words/numbers cleanly!
  if (highlightKeywords && !hasExplicit && tokens.length >= 2) {
    let hiCount = 0;
    for (let i = 0; i < tokens.length && hiCount < 2; i++) {
      if (tokens[i].isEmoji) continue;
      const bare = tokens[i].raw.replace(/^[.,!?;:"'()«»…-]+|[.,!?;:"'()«»…-]+$/g, '');
      const nextBare = tokens[i + 1] ? tokens[i + 1].raw.replace(/^[.,!?;:"'()«»…-]+|[.,!?;:"'()«»…-]+$/g, '') : '';
      const pair = nextBare ? `${bare} ${nextBare}` : '';
      if (pair && AUTO_KEYWORD_RE.test(pair)) {
        tokens[i].isKeyword = true;
        tokens[i + 1].isKeyword = true;
        hiCount += 2;
        i++;
      } else if (bare && (AUTO_KEYWORD_RE.test(bare) || /^\d+[.,]?\d*(?:%|k|tr|tỷ|m)?$/i.test(bare))) {
        tokens[i].isKeyword = true;
        hiCount++;
      }
    }
  }

  // Optional contextual auto-emoji at end of impactful cues
  if (autoEmoji && tokens.length && !tokens.some((t) => t.isEmoji)) {
    const plain = tokens.map((t) => t.raw).join(' ');
    for (const r of AUTO_EMOJI_RULES) {
      if (r.re.test(plain)) {
        tokens.push({ text: r.emoji, raw: r.emoji, isKeyword: false, isEmoji: true });
        break;
      }
    }
  }

  return tokens;
}

/**
 * Wrap tokenized words into lines (preserving keyword & word index metadata).
 */
function wrapViralTokenLines(ctx, tokens, maxWidth, maxLines = 2) {
  if (!tokens.length) return [];
  const spaceW = ctx.measureText(' ').width;
  const lines = [];
  let cur = [];
  let curW = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = { ...tokens[i], globalIdx: i };
    const w = ctx.measureText(tok.text).width;
    if (cur.length && curW + spaceW + w > maxWidth) {
      lines.push(cur);
      cur = [tok];
      curW = w;
    } else {
      curW += (cur.length ? spaceW : 0) + w;
      cur.push(tok);
    }
  }
  if (cur.length) lines.push(cur);

  if (lines.length <= maxLines) return lines;
  // Fold overflow into last allowed line cleanly
  const kept = lines.slice(0, maxLines);
  const rest = lines.slice(maxLines).flat();
  const lastLine = kept[maxLines - 1];
  for (const r of rest) lastLine.push(r);
  // Trim trailing tokens with ellipsis if way too wide
  while (lastLine.length > 2) {
    const txt = lastLine.map((t) => t.text).join(' ');
    if (ctx.measureText(txt).width <= maxWidth * 1.06) break;
    lastLine.pop();
    lastLine[lastLine.length - 1] = {
      ...lastLine[lastLine.length - 1],
      text: lastLine[lastLine.length - 1].text.replace(/…+$/, '') + '…',
    };
  }
  return kept;
}

function roundRect(ctx, x, y, w, h, r) {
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
 * Spring overshoot curve (0 -> 1.18 -> 1.0) for Hormozi/MrBeast/Neon word bounce!
 */
function springPopScale(progress01, peakScale = 1.18) {
  const t = Math.max(0, Math.min(1, progress01));
  if (t >= 1) return 1.0;
  if (t < 0.45) {
    const p = t / 0.45;
    return 0.80 + (peakScale - 0.80) * (1 - (1 - p) * (1 - p));
  }
  const p = (t - 0.45) / 0.55;
  return peakScale - (peakScale - 1.0) * (p * (2 - p));
}

/**
 * Compute active word index AND quantized pop step (0..5) for smooth 30fps animation
 * while keeping ~85% bitmap cache hits on static frames!
 */
export function computeViralWordTiming(tokens, cueStart, cueEnd, timeSec, enableKaraoke, enableBounce) {
  const dur = Math.max(0.08, (cueEnd || 0) - (cueStart || 0));
  const elapsed = Math.max(0, timeSec - (cueStart || 0));
  const frac = Math.max(0, Math.min(0.9999, elapsed / dur));

  // Cue-entry pop step (first 180ms of cue)
  const cuePopStep = enableBounce ? Math.min(5, Math.floor((elapsed / 0.18) * 5)) : 5;

  if (!enableKaraoke && !enableBounce) {
    return { activeWordIdx: -1, wordPopStep: 5, cuePopStep: 5 };
  }

  const spokenTokens = tokens.filter((t) => !t.isEmoji);
  if (!spokenTokens.length) return { activeWordIdx: -1, wordPopStep: 5, cuePopStep };

  const totalW = spokenTokens.reduce((s, t) => s + Math.max(2, t.raw.length), 0);
  const targetW = frac * totalW;
  let acc = 0;
  let activeWordIdx = 0;
  let wordStartFrac = 0;
  let wordEndFrac = 1;

  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].isEmoji) continue;
    const wWeight = Math.max(2, tokens[i].raw.length);
    const nextAcc = acc + wWeight;
    if (targetW <= nextAcc || i === tokens.length - 1) {
      activeWordIdx = i;
      wordStartFrac = acc / totalW;
      wordEndFrac = nextAcc / totalW;
      break;
    }
    acc = nextAcc;
  }

  const wordStartSec = cueStart + wordStartFrac * dur;
  const wordElapsed = Math.max(0, timeSec - wordStartSec);
  const wordPopStep = enableBounce ? Math.min(5, Math.floor((wordElapsed / 0.15) * 5)) : 5;
  return { activeWordIdx, wordPopStep, cuePopStep, wordEndFrac };
}

/**
 * Render Viral 2027 Subtitle Band onto subCacheCtx.
 * Returns { bandTop, bandH } or null if empty.
 */
export function renderViralSubtitleBand({
  subCacheCanvas,
  subCacheCtx,
  width,
  height,
  cleanCueText,
  origRaw,
  opts,
  tokens,
  timing,
  wrapOrigLines,
}) {
  const tpl = getViralTemplate(opts.viralTemplate || 'classic');
  const refMin = Math.min(width, height);
  const baseFontPx = Math.max(18, Math.round((Number(opts.subSize || 32) / 720) * refMin * 1.25));
  const fontPx = tpl.id === 'mrbeast' ? Math.round(baseFontPx * 1.08) : (tpl.id === 'comic_autocap' ? Math.round(baseFontPx * 1.12) : baseFontPx);
  const fontFamily = tpl.font || opts.subFont || 'Be Vietnam Pro ExtraBold';
  const fontWeight = (fontFamily === 'Bangers' || fontFamily === 'Anton SC') ? '400' : '900';
  const fontSpec = `${fontWeight} ${fontPx}px "${fontFamily}", "Be Vietnam Pro", system-ui, sans-serif`;

  const baseColor = tpl.textColor || opts.subColor || '#ffffff';
  let activeColor = tpl.activeColor || opts.karaokeColor || '#FFE600';
  if (activeColor.toLowerCase() === baseColor.toLowerCase()) {
    activeColor = baseColor.toLowerCase() === '#ffe600' ? '#38BDF8' : '#FFE600';
  }
  const keywordColor = tpl.keywordColor || activeColor;
  const highlightKeywords = opts.viralHighlight !== false;
  const useWordHighlight = Boolean(opts.karaokeEnabled || tpl.bounce);

  subCacheCtx.save();
  subCacheCtx.font = fontSpec;
  const maxTextW = width * (tpl.bgStyle === 'news_bar' ? 0.84 : 0.88);
  const tokenLines = wrapViralTokenLines(subCacheCtx, tokens, maxTextW, Number(opts.subMaxLines || 2));
  if (!tokenLines.length) {
    subCacheCtx.restore();
    return null;
  }

  const lineH = Math.round(fontPx * 1.28);
  const viTotalH = tokenLines.length * lineH;

  const origPx = Math.max(13, Math.round(fontPx * 0.68));
  const biPos = opts.bilingualPos === 'bottom' ? 'bottom' : 'top';
  let origLines = [];
  let origLineH = 0;
  let origTotalH = 0;
  let biGap = 0;
  if (origRaw) {
    subCacheCtx.font = `600 ${origPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    origLines = wrapOrigLines(subCacheCtx, origRaw, maxTextW, 2);
    origLineH = Math.round(origPx * 1.18);
    origTotalH = origLines.length * origLineH;
    biGap = Math.max(4, Math.round(fontPx * 0.16));
    subCacheCtx.font = fontSpec;
  }

  const newsHeaderH = tpl.bgStyle === 'news_bar' ? Math.round(fontPx * 0.78) : 0;
  const totalH = viTotalH + (origTotalH ? (origTotalH + biGap) : 0) + newsHeaderH;
  const marginBottomPx = (Number(opts.subMarginV || 16) / 100) * height;
  const blockBottom = height - marginBottomPx;
  const blockTop = Math.max(14, blockBottom - totalH);
  const padY = Math.round(fontPx * 0.28);
  const padMargin = Math.max(24, Math.round(fontPx * 0.75));
  const bandTop = Math.max(0, Math.floor(blockTop - padY - padMargin));
  const bandBottom = Math.min(height, Math.ceil(blockTop + totalH + padY + padMargin));
  const bandH = Math.max(48, bandBottom - bandTop);

  if (subCacheCanvas.width !== width || subCacheCanvas.height !== bandH) {
    subCacheCanvas.width = width;
    subCacheCanvas.height = bandH;
  } else {
    subCacheCtx.clearRect(0, 0, width, bandH);
  }

  const localBlockTop = blockTop - bandTop;
  const contentTop = localBlockTop + newsHeaderH;
  const viTop = (origTotalH && biPos === 'top') ? (contentTop + origTotalH + biGap) : contentTop;
  const origTop = (biPos === 'top') ? contentTop : (contentTop + viTotalH + biGap);

  // Measure widest line for backdrop plates
  subCacheCtx.font = fontSpec;
  const spaceW = subCacheCtx.measureText(' ').width;
  let widest = 0;
  const lineWidths = tokenLines.map((ln) => {
    let w = 0;
    for (let i = 0; i < ln.length; i++) {
      const kwBoost = (highlightKeywords && ln[i].isKeyword && tpl.id !== 'classic') ? 1.09 : 1.0;
      w += subCacheCtx.measureText(ln[i].text).width * kwBoost + (i > 0 ? spaceW : 0);
    }
    widest = Math.max(widest, w);
    return w;
  });
  if (origLines.length) {
    subCacheCtx.font = `600 ${origPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    for (const ol of origLines) widest = Math.max(widest, subCacheCtx.measureText(ol).width);
    subCacheCtx.font = fontSpec;
  }

  // Cue-level entrance scale for bounce templates
  const cueScale = tpl.bounce ? springPopScale(timing.cuePopStep / 5, 1.08) : 1.0;
  const pivotX = width * 0.5;
  const pivotY = localBlockTop + totalH * 0.5;

  subCacheCtx.save();
  if (Math.abs(cueScale - 1.0) > 0.005 || tpl.tiltDeg) {
    subCacheCtx.translate(pivotX, pivotY);
    if (tpl.tiltDeg) subCacheCtx.rotate((tpl.tiltDeg * Math.PI) / 180);
    if (Math.abs(cueScale - 1.0) > 0.005) subCacheCtx.scale(cueScale, cueScale);
    subCacheCtx.translate(-pivotX, -pivotY);
  }

  // Draw Template-Specific Background Plate
  const padX = Math.round(fontPx * 0.48);
  const bgStyle = tpl.bgStyle === 'auto' ? (opts.subBg ? 'dark_box' : 'none') : tpl.bgStyle;
  if (bgStyle === 'dark_box') {
    subCacheCtx.fillStyle = 'rgba(0, 0, 0, 0.68)';
    roundRect(subCacheCtx, width / 2 - widest / 2 - padX, localBlockTop - padY, widest + padX * 2, totalH + padY * 2, Math.round(fontPx * 0.32));
    subCacheCtx.fill();
  } else if (bgStyle === 'cyber_pill') {
    const bx = width / 2 - widest / 2 - padX * 1.15;
    const by = localBlockTop - padY;
    const bw = widest + padX * 2.3;
    const bh = totalH + padY * 2;
    subCacheCtx.fillStyle = 'rgba(9, 13, 31, 0.78)';
    roundRect(subCacheCtx, bx, by, bw, bh, Math.round(fontPx * 0.42));
    subCacheCtx.fill();
    const g = subCacheCtx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, '#38BDF8');
    g.addColorStop(0.5, '#A855F7');
    g.addColorStop(1, '#FF2E93');
    subCacheCtx.strokeStyle = g;
    subCacheCtx.lineWidth = Math.max(2, Math.round(fontPx * 0.07));
    roundRect(subCacheCtx, bx, by, bw, bh, Math.round(fontPx * 0.42));
    subCacheCtx.stroke();
  } else if (bgStyle === 'cinema_band') {
    const g = subCacheCtx.createLinearGradient(0, localBlockTop - padY * 1.6, 0, localBlockTop + totalH + padY * 1.6);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.25, 'rgba(0,0,0,0.68)');
    g.addColorStop(0.75, 'rgba(0,0,0,0.68)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    subCacheCtx.fillStyle = g;
    subCacheCtx.fillRect(0, localBlockTop - padY * 1.6, width, totalH + padY * 3.2);
  } else if (bgStyle === 'comic_box') {
    const bx = width / 2 - widest / 2 - padX * 1.05;
    const by = localBlockTop - padY * 0.9;
    const bw = widest + padX * 2.1;
    const bh = totalH + padY * 1.8;
    // Offset comic drop-shadow block
    subCacheCtx.fillStyle = '#000000';
    roundRect(subCacheCtx, bx + 6, by + 6, bw, bh, Math.round(fontPx * 0.25));
    subCacheCtx.fill();
    subCacheCtx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    roundRect(subCacheCtx, bx, by, bw, bh, Math.round(fontPx * 0.25));
    subCacheCtx.fill();
    subCacheCtx.strokeStyle = '#FFE600';
    subCacheCtx.lineWidth = Math.max(2.5, Math.round(fontPx * 0.08));
    roundRect(subCacheCtx, bx, by, bw, bh, Math.round(fontPx * 0.25));
    subCacheCtx.stroke();
  } else if (bgStyle === 'news_bar') {
    const bw = Math.min(width * 0.94, Math.max(width * 0.62, widest + padX * 2.2));
    const bx = (width - bw) * 0.5;
    const by = localBlockTop - padY * 0.6;
    const bh = totalH + padY * 1.4;
    // Main dark-slate ticker bar
    subCacheCtx.fillStyle = 'rgba(10, 14, 24, 0.92)';
    roundRect(subCacheCtx, bx, by + newsHeaderH * 0.65, bw, bh - newsHeaderH * 0.65, 8);
    subCacheCtx.fill();
    // Red left accent stripe
    subCacheCtx.fillStyle = '#EF4444';
    subCacheCtx.fillRect(bx, by + newsHeaderH * 0.65, Math.max(6, Math.round(fontPx * 0.2)), bh - newsHeaderH * 0.65);
    // Red "TIN NÓNG" badge tab on top-left
    const tagPx = Math.max(11, Math.round(fontPx * 0.44));
    const tagW = Math.round(tagPx * 6.4);
    const tagH = Math.round(newsHeaderH * 0.92);
    subCacheCtx.fillStyle = '#DC2626';
    roundRect(subCacheCtx, bx, by, tagW, tagH, 5);
    subCacheCtx.fill();
    subCacheCtx.font = `900 ${tagPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    subCacheCtx.fillStyle = '#FFFFFF';
    subCacheCtx.textAlign = 'center';
    subCacheCtx.textBaseline = 'middle';
    subCacheCtx.fillText('● TIN NÓNG', bx + tagW * 0.5, by + tagH * 0.52);
    subCacheCtx.font = fontSpec;
  } else if (bgStyle === 'glass_pill') {
    const bx = width / 2 - widest / 2 - padX * 1.1;
    const by = localBlockTop - padY;
    const bw = widest + padX * 2.2;
    const bh = totalH + padY * 2;
    subCacheCtx.fillStyle = 'rgba(15, 23, 42, 0.58)';
    roundRect(subCacheCtx, bx, by, bw, bh, Math.round(fontPx * 0.45));
    subCacheCtx.fill();
    subCacheCtx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
    subCacheCtx.lineWidth = 1.5;
    roundRect(subCacheCtx, bx, by, bw, bh, Math.round(fontPx * 0.45));
    subCacheCtx.stroke();
  }

  // Draw Bilingual Original Line
  if (origLines.length) {
    subCacheCtx.save();
    subCacheCtx.font = `600 ${origPx}px "Be Vietnam Pro", system-ui, sans-serif`;
    subCacheCtx.textAlign = 'center';
    subCacheCtx.textBaseline = 'middle';
    subCacheCtx.lineJoin = 'round';
    subCacheCtx.lineWidth = Math.max(2, Math.round(origPx * 0.14));
    subCacheCtx.strokeStyle = 'rgba(0,0,0,0.82)';
    subCacheCtx.fillStyle = opts.bilingualColor || '#E2E8F0';
    for (let oi = 0; oi < origLines.length; oi++) {
      const oy = origTop + oi * origLineH + origLineH / 2;
      subCacheCtx.strokeText(origLines[oi], width / 2, oy);
      subCacheCtx.fillText(origLines[oi], width / 2, oy);
    }
    subCacheCtx.restore();
  }

  // Draw Main Vietnamese Viral Token Lines
  subCacheCtx.font = fontSpec;
  subCacheCtx.textAlign = 'left';
  subCacheCtx.textBaseline = 'middle';
  subCacheCtx.lineJoin = 'round';
  subCacheCtx.miterLimit = 2;

  const baseStrokeW = Math.max(2.5, Math.round(fontPx * (tpl.strokeScale || 0.16)));

  for (let li = 0; li < tokenLines.length; li++) {
    const ln = tokenLines[li];
    const lineW = lineWidths[li];
    const y = viTop + li * lineH + lineH / 2;
    let curX = width / 2 - lineW / 2;

    for (let wi = 0; wi < ln.length; wi++) {
      const tok = ln[wi];
      const isKw = Boolean(highlightKeywords && tok.isKeyword);
      const isActive = useWordHighlight && timing.activeWordIdx === tok.globalIdx;
      const baseW = subCacheCtx.measureText(tok.text).width;
      const kwLayoutScale = (isKw && tpl.id !== 'classic') ? 1.09 : 1.0;
      const slotW = baseW * kwLayoutScale;

      let wordScale = kwLayoutScale;
      if (isActive && tpl.bounce) {
        wordScale *= springPopScale(timing.wordPopStep / 5, tpl.popScale || 1.18);
      } else if (isActive && opts.karaokeEnabled) {
        wordScale *= 1.06;
      }

      const fill = isActive
        ? activeColor
        : (isKw ? keywordColor : baseColor);

      const cx = curX + slotW * 0.5;
      subCacheCtx.save();
      subCacheCtx.translate(cx, y);
      if (Math.abs(wordScale - 1.0) > 0.005) {
        subCacheCtx.scale(wordScale, wordScale);
      }
      subCacheCtx.textAlign = 'center';

      // Hormozi / MrBeast / Comic hard punch drop-shadow
      if (tpl.hardShadow && !tok.isEmoji) {
        subCacheCtx.shadowColor = 'transparent';
        subCacheCtx.shadowBlur = 0;
        subCacheCtx.fillStyle = tpl.hardShadow.color;
        subCacheCtx.strokeStyle = tpl.hardShadow.color;
        subCacheCtx.lineWidth = baseStrokeW;
        subCacheCtx.strokeText(tok.text, tpl.hardShadow.x, tpl.hardShadow.y);
        subCacheCtx.fillText(tok.text, tpl.hardShadow.x, tpl.hardShadow.y);
      }

      // Neon Cyber glow
      if (tpl.glowColor && !tok.isEmoji) {
        subCacheCtx.shadowColor = isKw ? (tpl.keywordGlow || tpl.glowColor) : (isActive ? tpl.glowColor : 'rgba(15,23,42,0.8)');
        subCacheCtx.shadowBlur = (isActive || isKw) ? Math.max(12, Math.round(fontPx * 0.42)) : 6;
        subCacheCtx.shadowOffsetY = 0;
      } else if (!tpl.hardShadow) {
        subCacheCtx.shadowColor = 'rgba(0,0,0,0.68)';
        subCacheCtx.shadowBlur = 4;
        subCacheCtx.shadowOffsetY = 2;
      }

      if (!tok.isEmoji) {
        subCacheCtx.lineWidth = baseStrokeW;
        subCacheCtx.strokeStyle = tpl.strokeColor || '#000000';
        subCacheCtx.strokeText(tok.text, 0, 0);
      }
      subCacheCtx.fillStyle = fill;
      subCacheCtx.fillText(tok.text, 0, 0);
      subCacheCtx.restore();

      curX += slotW + spaceW;
    }
  }

  subCacheCtx.restore();
  subCacheCtx.restore();
  return { bandTop, bandH };
}
