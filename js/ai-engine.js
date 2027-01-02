/**
 * Client-Side AI Translation Engine (0đ Server Cost):
 *  - Mode 1: Groq Whisper-large-v3-turbo + Groq LLM / Gemini Flash Hybrid (ultra-fast 3-8s!)
 *  - Mode 2: Gemini Direct Multimodal Audio (+ optional Video Frames Vision mode)
 */

import { formatSrt, parseSrt, extractSpeakerTag } from './srt.js?v=805';
import { extractSfxTags, buildSfxPromptInstruction } from './sfx-engine.js?v=805';
import { buildViralPromptInstruction, stripHighlightMarkers, normalizeHighlightMarkers } from './viral-subtitles.js?v=805';
import { buildSeriesMemoryInstruction } from './cloud-sync.js?v=805';

const STYLE_PROMPTS = {
  modern: 'Biên kịch lồng tiếng TikTok/Douyin 100% văn nói tiếng Việt đời thường, mượt tai như người Việt nói thật (đảo câu thuận miệng, CẤM dịch word-by-word kiểu Google Dịch; dùng tự nhiên đấy/nhé/luôn/thôi/hóa ra/cơ mà và dấu phẩy/chấm than đúng nhịp lấy hơi). Xưng hô ĐỐI XỨNG 2 chiều chuẩn vai vế (A gọi B là anh & xưng em thì B PHẢI gọi A là em/chú em & xưng anh — CẤM B gọi A là ông/chàng trai; không mặc định ông/tôi trừ khi bằng tuổi).',
  gau: 'Phong cách "Gấu hài hước": mặn mà, trẻ trung, bắt trend TikTok/Douyin duyên dáng (toang rồi, ảo thật đấy, chịu luôn...) nhưng vẫn bám đúng mạch & ý chính của câu gốc.',
  review: 'Phong cách Review phim / Kể chuyện triệu view: giọng kể cuốn hút, kịch tính, gãy gọn, xưng hô sống động (anh chàng, cô nàng, hắn ta, ông trùm...) và giữ chuẩn tình tiết gốc.',
  sales: 'Phong cách Bán hàng / Review sản phẩm chốt đơn: nhiệt tình, gần gũi, chân thật như người dùng khen thật (mọi người ơi, nhìn này, xịn thật sự...), giữ chuẩn công dụng/giá cả gốc.',
  knowledge: 'Phong cách Kiến thức / Tin tức lôi cuốn: chuyển câu hàn lâm sang cách nói đời thường sắc bén, dễ hiểu ngay lần nghe đầu, giữ chuẩn 100% số liệu & thuật ngữ gốc.',
  ancient: 'Phong cách Cổ trang / Kiếm hiệp lồng tiếng phim bộ: lời thoại vang, gọn, sắc, chuẩn vai vế (ta/ngươi, bản vương, tại hạ, công tử, điện hạ...), giàu khí chất, cấm từ hiện đại.',
  xianxia: 'Phong cách Tiên hiệp / Huyền huyễn hoạt hình 3D: uy nghiêm, bá khí, dứt khoát, chuẩn thuật ngữ tu tiên (đạo hữu, tiền bối, bản tọa, linh khí, độ kiếp, pháp bảo...), cấm từ hiện đại.',
  ceo: 'Phong cách Tổng tài / Đô thị drama: lời thoại sắc bén, sang chảnh, giàu kịch tính chuẩn phim ngắn tổng tài Douyin (tổng tài, sếp, phu nhân, thiếu gia, anh/em).',
};

const GROQ_CHAT_MODELS = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'openai/gpt-oss-120b',
  'qwen/qwen3-32b',
];

const GEMINI_FALLBACK_MODELS = [
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
];

const GEMINI_KEY_RE = /(?:AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z._-]{30,})/g;
const GROQ_KEY_RE = /gsk_[0-9A-Za-z_-]{20,}/g;
const VALID_GEMINI_KEY_CACHE = new Map(); // key -> { exp, endpoint: 'aistudio' | 'vertex' }

function isAqKey(key) {
  return String(key || '').startsWith('AQ.');
}

function buildGeminiGenerateUrl(model, key, endpoint = 'aistudio') {
  if (endpoint === 'vertex') {
    return `https://aiplatform.googleapis.com/v1/publishers/google/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
  }
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
}

function sanitizeKeyInput(raw) {
  return String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF\u00AD\u00A0]/g, ' ')
    .replace(/["'`“”‘’<>()[\]{}]/g, ' ');
}

export function parseApiKeys(raw, provider = '') {
  const cleaned = sanitizeKeyInput(raw);
  const seen = new Set();
  if (provider === 'gemini') {
    for (const m of cleaned.matchAll(GEMINI_KEY_RE)) {
      seen.add(m[0]);
    }
    return [...seen];
  }
  if (provider === 'groq') {
    for (const m of cleaned.matchAll(GROQ_KEY_RE)) {
      seen.add(m[0]);
    }
    return [...seen];
  }
  for (const part of cleaned.split(/[\r\n,;\s]+/)) {
    const k = part.trim();
    if (k.length >= 15) seen.add(k);
  }
  return [...seen];
}

function isNetworkFetchError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    err?.name === 'TypeError' ||
    msg.includes('load failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('the internet connection appears to be offline')
  );
}

async function fetchWithRetry(url, options = {}, maxRetries = 2) {
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options?.signal?.aborted) throw new Error('Đã hủy tác vụ.');
    try {
      return await fetch(url, { cache: 'no-store', ...options });
    } catch (e) {
      if (e?.name === 'AbortError' || options?.signal?.aborted) throw new Error('Đã hủy tác vụ.');
      lastErr = e;
      if (!isNetworkFetchError(e) || attempt >= maxRetries) break;
      await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
    }
  }
  if (isNetworkFetchError(lastErr)) {
    throw new Error('Mất kết nối mạng (Safari iOS ngắt phiên cũ). Hãy bấm tải lại trang (🔄) hoặc kiểm tra Wi-Fi/4G rồi thử lại!');
  }
  throw lastErr;
}

function isInvalidGeminiKeyResponse(status, txt) {
  const low = String(txt || '').toLowerCase();
  if (status === 401) return true;
  if (status === 400 && (low.includes('api_key_invalid') || low.includes('api key not valid') || low.includes('api key expired'))) return true;
  if (status === 403 && (low.includes('api_key_invalid') || low.includes('api key not valid') || low.includes('permission_denied') || low.includes('referrer'))) return true;
  return false;
}

export async function validateGeminiKeys(rawOrKeys, signal) {
  const keys = Array.isArray(rawOrKeys) ? rawOrKeys : parseApiKeys(rawOrKeys, 'gemini');
  if (!keys.length) {
    return {
      ok: false,
      invalid: true,
      error: 'Gemini API Key không đúng định dạng! Key Gemini chuẩn bắt đầu bằng "AIza..." hoặc "AQ...." lấy miễn phí tại aistudio.google.com/apikey.',
    };
  }
  const now = Date.now();
  const validKeys = [];
  let sawInvalid = false;
  let sawReferrerBlocked = false;
  let lastNetErr = null;

  for (const key of keys) {
    const cached = VALID_GEMINI_KEY_CACHE.get(key);
    if (cached && cached.exp > now) {
      validKeys.push(key);
      continue;
    }
    try {
      const r = await fetchWithRetry(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
        { method: 'GET', signal },
        1
      );
      if (r.ok || r.status === 429 || r.status === 503) {
        VALID_GEMINI_KEY_CACHE.set(key, { exp: now + 10 * 60 * 1000, endpoint: 'aistudio' });
        validKeys.push(key);
        continue;
      }
      const txt = await r.text().catch(() => '');
      // For new Google AQ.* keys (Vertex AI Express / new Auth keys), test aiplatform.googleapis.com!
      if (isAqKey(key) && isInvalidGeminiKeyResponse(r.status, txt)) {
        try {
          const vr = await fetchWithRetry(
            buildGeminiGenerateUrl('gemini-2.5-flash', key, 'vertex'),
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal,
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
                generationConfig: { maxOutputTokens: 4 },
              }),
            },
            1
          );
          if (vr.ok || vr.status === 429 || vr.status === 503) {
            VALID_GEMINI_KEY_CACHE.set(key, { exp: now + 10 * 60 * 1000, endpoint: 'vertex' });
            validKeys.push(key);
            continue;
          }
          const vtxt = await vr.text().catch(() => '');
          if (isInvalidGeminiKeyResponse(vr.status, vtxt)) {
            sawInvalid = true;
            if (/referrer/i.test(vtxt)) sawReferrerBlocked = true;
          } else {
            // Model-not-found or non-auth 4xx on probe: still allow key on vertex
            VALID_GEMINI_KEY_CACHE.set(key, { exp: now + 10 * 60 * 1000, endpoint: 'vertex' });
            validKeys.push(key);
          }
          continue;
        } catch (ve) {
          if (String(ve?.message || '').includes('Đã hủy')) throw ve;
          // Network error during vertex probe: don't falsely block AQ key
          VALID_GEMINI_KEY_CACHE.set(key, { exp: now + 5 * 60 * 1000, endpoint: 'vertex' });
          validKeys.push(key);
          continue;
        }
      }
      if (isInvalidGeminiKeyResponse(r.status, txt)) {
        sawInvalid = true;
        if (/referrer/i.test(txt)) sawReferrerBlocked = true;
      } else {
        validKeys.push(key);
      }
    } catch (e) {
      if (String(e?.message || '').includes('Đã hủy')) throw e;
      lastNetErr = e;
    }
  }

  if (validKeys.length > 0) return { ok: true, validKeys };
  if (sawReferrerBlocked) {
    return {
      ok: false,
      invalid: true,
      error: 'Gemini API Key này đang bị giới hạn tên miền (HTTP Referrer). Hãy tạo Key mới không giới hạn tại aistudio.google.com/apikey!',
    };
  }
  if (sawInvalid) {
    return {
      ok: false,
      invalid: true,
      error: 'Gemini API Key không hợp lệ hoặc đã bị thu hồi! Hãy mở mục 🔑 API Key → xóa cũ, vào aistudio.google.com/apikey tạo Key mới (AIza... hoặc AQ....) rồi dán lại.',
    };
  }
  return { ok: true, validKeys: keys, warning: lastNetErr?.message || '' };
}

function buildStyleInstruction(styles) {
  const list = (Array.isArray(styles) ? styles : [styles]).filter((s) => STYLE_PROMPTS[s]);
  if (!list.length) return STYLE_PROMPTS.modern;
  return list.map((s) => STYLE_PROMPTS[s]).join(' Kết hợp thêm: ');
}

function buildGlossaryInstruction(glossary) {
  const lines = String(glossary || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (!lines.length) return '';
  return `\nTỪ ĐIỂN CỐ ĐỊNH CỦA KÊNH (BẮT BUỘC dùng đúng từ dịch sau):\n${lines.map((l) => `- ${l}`).join('\n')}\n`;
}

function applyGlossaryToCues(cues, glossary) {
  const pairs = [];
  for (const raw of String(glossary || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(.+?)(?:=>|->|=)(.+)$/);
    if (m && m[1].trim() && m[2].trim()) pairs.push([m[1].trim(), m[2].trim()]);
  }
  if (!pairs.length) return cues;
  return cues.map((c) => {
    let t = c.text || '';
    for (const [src, dst] of pairs) {
      const esc = src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp(esc, 'giu'), dst);
    }
    return { ...c, text: t };
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu âm thanh'));
    reader.readAsDataURL(blob);
  });
}

async function resolveGeminiModels(apiKeys, signal) {
  const listKeys = Array.isArray(apiKeys) ? apiKeys : [apiKeys];
  for (const apiKey of listKeys) {
    if (!apiKey) continue;
    try {
      const r = await fetchWithRetry(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
        { method: 'GET', signal },
        1
      );
      if (!r.ok) continue;
      const data = await r.json();
      const list = (data.models || [])
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((name) => {
          const low = name.toLowerCase();
          if (!low.startsWith('gemini-') || !low.includes('flash')) return false;
          if (/(tts|image|embedding|live|robotics|computer|lyria|transcribe|1\.5|1\.0)/.test(low)) return false;
          return true;
        });
      const ordered = [];
      for (const pref of ['gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest']) {
        if (list.includes(pref)) ordered.push(pref);
      }
      for (const m of list) {
        if (!ordered.includes(m)) ordered.push(m);
      }
      for (const fb of GEMINI_FALLBACK_MODELS) {
        if (!ordered.includes(fb)) ordered.push(fb);
      }
      return ordered.slice(0, 8);
    } catch (e) {
      if (String(e?.message || '').includes('Đã hủy')) throw e;
    }
  }
  return GEMINI_FALLBACK_MODELS;
}

async function callGeminiJsonOrText(apiKeys, contents, signal, pinnedState = null) {
  let models = pinnedState?.resolvedGeminiModels || null;
  if (!models) {
    models = await resolveGeminiModels(apiKeys, signal);
    if (pinnedState) pinnedState.resolvedGeminiModels = models;
  }
  // Keep pinned working model FIRST across batches so tone & translation quality stay uniform!
  const orderedModels = pinnedState?.geminiModel && models.includes(pinnedState.geminiModel)
    ? [pinnedState.geminiModel, ...models.filter((m) => m !== pinnedState.geminiModel)]
    : models;
  let lastErr = null;
  let invalidKeyCount = 0;
  // Ensure role:'user' is present on contents (required by Vertex AI Express endpoint, accepted by AI Studio too!)
  const normContents = (contents || []).map((c) => (c && !c.role ? { role: 'user', ...c } : c));

  for (let ki = 0; ki < apiKeys.length; ki++) {
    const key = apiKeys[ki];
    const cached = VALID_GEMINI_KEY_CACHE.get(key);
    let endpoint = cached?.endpoint || 'aistudio';
    let switchedToVertex = false;

    for (let mi = 0; mi < orderedModels.length; mi++) {
      const model = orderedModels[mi];
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      // Retry the pinned model once after a brief pause on transient 429/503 before downgrading!
      const maxAttempts = (pinnedState?.geminiModel === model || mi === 0) ? 2 : 1;
      for (let att = 0; att < maxAttempts; att++) {
        try {
          const r = await fetchWithRetry(
            buildGeminiGenerateUrl(model, key, endpoint),
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal,
              body: JSON.stringify({
                contents: normContents,
                generationConfig: {
                  temperature: 0.34,
                  maxOutputTokens: 8192,
                },
              }),
            },
            2
          );
          if (r.status === 429 || r.status === 503) {
            lastErr = new Error(`Gemini ${model} đang quá tải (${r.status}). Hãy chờ vài giây thử lại hoặc dán thêm 1–2 Gemini Key phụ!`);
            if (att + 1 < maxAttempts) {
              await new Promise((res) => setTimeout(res, 950));
              continue;
            }
            break;
          }
          if (!r.ok) {
            const txt = await r.text();
            if (isInvalidGeminiKeyResponse(r.status, txt)) {
              // Auto-switch AQ.* keys from AI Studio endpoint -> Vertex AI Express endpoint and retry same model!
              if (isAqKey(key) && endpoint === 'aistudio' && !switchedToVertex) {
                endpoint = 'vertex';
                switchedToVertex = true;
                VALID_GEMINI_KEY_CACHE.set(key, { exp: Date.now() + 10 * 60 * 1000, endpoint: 'vertex' });
                mi--;
                break;
              }
              invalidKeyCount++;
              VALID_GEMINI_KEY_CACHE.delete(key);
              lastErr = new Error(
                /referrer/i.test(txt)
                  ? 'Gemini API Key đang bị giới hạn tên miền (HTTP Referrer). Hãy tạo Key mới không giới hạn tại aistudio.google.com/apikey!'
                  : 'Gemini API Key không hợp lệ hoặc đã bị thu hồi! Hãy mở mục 🔑 API Key → xóa cũ, tạo Key mới (AIza... hoặc AQ....) tại aistudio.google.com/apikey rồi dán lại.'
              );
              mi = orderedModels.length;
              break;
            }
            lastErr = new Error(`Gemini ${model} (${r.status}): ${txt.slice(0, 160)}`);
            break;
          }
          const data = await r.json();
          const text = (data?.candidates?.[0]?.content?.parts || [])
            .map((p) => p.text || '')
            .join('\n')
            .trim();
          if (text) {
            if (pinnedState && !pinnedState.geminiModel) pinnedState.geminiModel = model;
            return text;
          }
          break;
        } catch (e) {
          if (e.name === 'AbortError' || String(e?.message || '').includes('Đã hủy')) throw new Error('Đã hủy tác vụ.');
          lastErr = e;
          break;
        }
      }
    }
  }
  if (invalidKeyCount === apiKeys.length && lastErr) throw lastErr;
  throw lastErr || new Error('Không gọi được Gemini AI. Hãy kiểm tra lại Gemini API Key.');
}

async function callGroqChat(groqKeys, systemPrompt, userPrompt, signal, pinnedState = null) {
  let lastErr = null;
  const orderedModels = pinnedState?.groqModel && GROQ_CHAT_MODELS.includes(pinnedState.groqModel)
    ? [pinnedState.groqModel, ...GROQ_CHAT_MODELS.filter((m) => m !== pinnedState.groqModel)]
    : GROQ_CHAT_MODELS;
  for (const key of groqKeys) {
    for (const model of orderedModels) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      const maxAttempts = pinnedState?.groqModel === model ? 2 : 1;
      for (let att = 0; att < maxAttempts; att++) {
        try {
          const r = await fetchWithRetry('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
            },
            signal,
            body: JSON.stringify({
              model,
              temperature: 0.34,
              max_tokens: 3072,
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
              ],
            }),
          }, 2);
          if (r.status === 429 || r.status === 503) {
            lastErr = new Error(`Groq ${model} chạm giới hạn (${r.status})`);
            if (att + 1 < maxAttempts) {
              await new Promise((res) => setTimeout(res, 900));
              continue;
            }
            break;
          }
          if (r.status === 401 || r.status === 403) {
            lastErr = new Error('Groq API Key không hợp lệ hoặc đã hết hạn! Hãy kiểm tra lại mã "gsk_..." tại console.groq.com/keys.');
            return Promise.reject(lastErr);
          }
          if (!r.ok) {
            const t = await r.text();
            lastErr = new Error(`Groq ${model} (${r.status}): ${t.slice(0, 160)}`);
            break;
          }
          const data = await r.json();
          const content = data?.choices?.[0]?.message?.content?.trim();
          if (content) {
            if (pinnedState && !pinnedState.groqModel) pinnedState.groqModel = model;
            return content;
          }
          break;
        } catch (e) {
          if (e.name === 'AbortError' || String(e?.message || '').includes('Đã hủy')) throw new Error('Đã hủy tác vụ.');
          lastErr = e;
          break;
        }
      }
    }
  }
  throw lastErr || new Error('Groq dịch thất bại.');
}

function cleanTranslatedCue(raw, multiSpeaker = false, keepHighlights = false) {
  let s = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/^\s*\[?\d+\]?[.):\-]+\s*/, '')
    .replace(/^\(\s*(?:\d{1,2}:\d{2}\s*,\s*)?\d+(?:\.\d+)?s\s*\)\s*/i, '')
    .replace(/\[\s*nghi\s+nghe\s+nhầm\s*\]\s*/gi, '')
    .replace(/\r?\n+/g, ' ')
    .trim();
  // Extract optional [SFX:<id>] before stripping stage directions so SFX is captured cleanly & NEVER shown on screen!
  const { sfxIds, cleanText: noSfx } = extractSfxTags(s);
  const { speaker, text } = extractSpeakerTag(noSfx);
  let body = text
    .replace(/^\(\s*(?:\d{1,2}:\d{2}\s*,\s*)?\d+(?:\.\d+)?s\s*\)\s*/i, '')
    .replace(/\[\s*nghi\s+nghe\s+nhầm\s*\]\s*/gi, '')
    .replace(/[\[(]\s*(?:nhạc(?:\s+nền)?|âm\s+nhạc|tiếng\s+cười|cười|vỗ\s+tay|tiếng\s+vỗ\s+tay|im\s+lặng|music|applause|laughter|bgm|sfx|sound\s+effect)[^\]\)]{0,28}[\])]/gi, ' ')
    .replace(/[♪♫]+[^♪♫]*[♪♫]+/g, ' ')
    .replace(/[*`_♪♫]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (keepHighlights) {
    // v8.0.5: repair broken/unmatched {{ or }} right after AI response
    body = normalizeHighlightMarkers(body, { keepNewlines: false });
  } else {
    body = stripHighlightMarkers(body);
  }
  if (!body || !/[a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(body)) {
    return { text: '', sfx: '' };
  }
  const finalText = (multiSpeaker && speaker) ? `[${speaker}] ${body}` : body;
  return { text: finalText, sfx: sfxIds[0] || '' };
}

function cleanTranslatedCueText(raw, multiSpeaker = false, keepHighlights = false) {
  return cleanTranslatedCue(raw, multiSpeaker, keepHighlights).text;
}

function needsLineRepair(viText, origText) {
  const v = stripHighlightMarkers(extractSpeakerTag(String(viText || '')).text);
  const o = String(origText || '').trim();
  if (!v) return true;
  // Untranslated CJK characters leaked into Vietnamese output
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(v)) return true;
  // Raw Chinese internet slang "666" left untranslated for TTS
  if (/(?<!\d)666(?!\d)/.test(v)) return true;
  // Contradictory mixed pronouns in one short sentence ("ông ... em" / "em ... ông")
  if (v.length <= 110 && /(?:\bông\b.{0,36}\bem\b|\bem\b.{0,36}\bông\b)/iu.test(v)) return true;
  // Identical to long non-Vietnamese source text
  if (o.length >= 8 && v.toLowerCase() === o.toLowerCase() && !/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(v)) {
    return true;
  }
  return false;
}

/**
 * Prevent erratic [M]/[F] speaker tag glitches when multiSpeaker is enabled:
 *  - Fills missing tags from neighbors
 *  - Smooths isolated 1-line flips (A, B, A) inside continuous speech
 *  - Locks single-narrator videos (>= 88% dominant speaker with no real >= 3-line dialogue turns) to 1 voice so it NEVER jumps!
 */
function stabilizeMultiSpeakerTags(cues) {
  if (!Array.isArray(cues) || !cues.length) return cues || [];
  const tags = cues.map((c) => extractSpeakerTag(c.text).speaker);
  const firstKnown = tags.find(Boolean) || 'M';
  for (let i = 0; i < tags.length; i++) {
    if (!tags[i]) tags[i] = (i > 0 && tags[i - 1]) ? tags[i - 1] : firstKnown;
  }
  const smoothed = [...tags];
  // 1. Smooth isolated 1-line flips (A, B, A) when pauses are short (<= 2.2s)
  for (let i = 1; i < smoothed.length - 1; i++) {
    if (smoothed[i - 1] === smoothed[i + 1] && smoothed[i] !== smoothed[i - 1]) {
      const gapPrev = cues[i].start - cues[i - 1].end;
      const gapNext = cues[i + 1].start - cues[i].end;
      if (gapPrev <= 2.2 && gapNext <= 2.2) {
        smoothed[i] = smoothed[i - 1];
      }
    }
  }
  // 2. Dominant-narrator guard: if >= 88% of cues are 1 speaker AND minority never holds a >= 3-line turn, lock entire video to narrator!
  if (smoothed.length >= 8) {
    const mCount = smoothed.filter((t) => t === 'M').length;
    const fCount = smoothed.length - mCount;
    const dom = mCount >= fCount ? 'M' : 'F';
    const minTag = dom === 'M' ? 'F' : 'M';
    const domRatio = Math.max(mCount, fCount) / smoothed.length;
    let maxMinRun = 0;
    let curRun = 0;
    for (const t of smoothed) {
      if (t === minTag) { curRun++; maxMinRun = Math.max(maxMinRun, curRun); }
      else curRun = 0;
    }
    if (domRatio >= 0.88 && maxMinRun < 3) {
      for (let i = 0; i < smoothed.length; i++) smoothed[i] = dom;
    }
  }
  return cues.map((c, i) => {
    const body = extractSpeakerTag(c.text).text;
    return { ...c, text: `[${smoothed[i]}] ${body}` };
  });
}

function parseNumberedLinesDetailed(rawText, count, expectedStartNum = 1) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/```/g, '')
    .trim();

  // Try JSON array first (reject numeric arrays like "[1]" from single-cue "[1] Xin chào" output!)
  try {
    const jMatch = cleaned.match(/\[[\s\S]*\]/);
    if (jMatch) {
      const arr = JSON.parse(jMatch[0]);
      if (
        Array.isArray(arr) &&
        arr.length > 0 &&
        arr.every((x) => typeof x === 'string' || (x && typeof x === 'object' && !Array.isArray(x)))
      ) {
        const mapped = arr
          .map((x) => (typeof x === 'string' ? x : (x?.vi || x?.text || '')))
          .map((s) => String(s || '').replace(/^\[?\d+\]?[.):\-\s]+/, '').trim());
        const filled = mapped.filter(Boolean).length;
        if (filled > 0) {
          return {
            lines: Array.from({ length: count }, (_, i) => mapped[i] || ''),
            matched: Math.min(count, filled),
            exact: mapped.length === count && filled === count,
          };
        }
      }
    }
  } catch {}

  const pairs = [];
  for (const line of cleaned.split('\n')) {
    const m = line.trim().match(/^\[?(\d+)\]?[.):\-\s]+(.+)$/);
    if (m) {
      const num = Number(m[1]);
      const body = m[2].replace(/^\(\s*\d+(?:\.\d+)?s\s*\)\s*/i, '').trim();
      if (Number.isFinite(num) && body) pairs.push({ num, body });
    }
  }

  if (pairs.length > 0) {
    // Handle BOTH 1-based numbering ([1]..[N]) AND accidental global numbering ([37]..[72]) cleanly!
    const mapLocal = new Map();
    const mapGlobal = new Map();
    const minNum = pairs[0].num;
    for (const p of pairs) {
      const idx1 = p.num - 1;
      if (idx1 >= 0 && idx1 < count && !mapLocal.has(idx1)) mapLocal.set(idx1, p.body);
      const base = expectedStartNum > 1 && minNum >= expectedStartNum - 2 ? expectedStartNum : minNum;
      const idxG = p.num - base;
      if (idxG >= 0 && idxG < count && !mapGlobal.has(idxG)) mapGlobal.set(idxG, p.body);
    }
    const chosen = mapGlobal.size > mapLocal.size ? mapGlobal : mapLocal;
    if (chosen.size >= Math.ceil(count * 0.5)) {
      return {
        lines: Array.from({ length: count }, (_, i) => chosen.get(i) || ''),
        matched: chosen.size,
        exact: chosen.size === count,
      };
    }
  }

  // Fallback: drop conversational preamble lines ("Dưới đây là bản dịch:", etc.) before aligning
  const plain = cleaned
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s && !/^(?:dưới đây là|bản dịch|here is|sure,|ok[,!])/i.test(s))
    .map((s) => s.replace(/^\[?\d+\]?[.):\-\s]+/, '').replace(/^\(\s*\d+(?:\.\d+)?s\s*\)\s*/i, '').trim())
    .filter(Boolean);
  return {
    lines: Array.from({ length: count }, (_, i) => plain[i] || ''),
    matched: Math.min(count, plain.length),
    exact: plain.length === count,
  };
}

function parseNumberedLines(rawText, count, expectedStartNum = 1) {
  return parseNumberedLinesDetailed(rawText, count, expectedStartNum).lines;
}

function buildSourceLangInstruction(sourceLang = 'auto') {
  const lang = String(sourceLang || 'auto').trim().toLowerCase();
  if (lang === 'en' || lang === 'english') {
    return (
      'CHUYÊN GIA BẢN ĐỊA HÓA TIẾNG ANH → TIẾNG VIỆT (TỰ NHIÊN 100%, CẤM DỊCH MÁY):\n' +
      '- Chuyển câu bị động tiếng Anh sang chủ động tự nhiên kiểu Việt; bản địa hóa thành ngữ/tiếng lóng (no way, hit different, lowkey, bro, dude...) sang khẩu ngữ Việt mượt mà.\n' +
      '- Chọn xưng hô linh hoạt theo ngữ cảnh (mình/bạn, anh/em, tao/mày, tôi/ông) thay vì lặp "tôi/bạn". Rút gọn súc tích ~15% để khớp nhịp lồng tiếng.\n'
    );
  }
  if (lang === 'ja' || lang === 'japanese') {
    return (
      'CHUYÊN GIA BẢN ĐỊA HÓA TIẾNG NHẬT → TIẾNG VIỆT (CHUẨN ANIME / ĐỜI SỐNG / REVIEW):\n' +
      '- Đọc kỹ đến tận cuối câu tiếng Nhật (động từ, phủ định 〜ない/〜じゃない, sắc thái 〜よね/〜じゃん) trước khi dịch, không đảo ngược nghĩa.\n' +
      '- Tự khôi phục chủ ngữ ẩn theo mạch hội thoại; chuyển kính ngữ & hậu tố (-san, senpai, sensei, -sama, onii-chan...) sang vai vế tiếng Việt tự nhiên, không để sót Kanji/Kana.\n'
    );
  }
  if (lang === 'zh' || lang === 'chinese') {
    return 'CHUYÊN GIA BẢN ĐỊA HÓA TIẾNG TRUNG → BIÊN KỊCH LỒNG TIẾNG VIỆT: Việt hóa triệt để khẩu ngữ Douyin/Bilibili, tiếng địa phương (管管管→được luôn/cứ dán đi, 干啥/干熊的→làm gì đấy) & tiếng lóng (666→đỉnh thật sự/quá chất, CẤM để số 666 cho TTS đọc thành sáu trăm sáu mươi sáu!; 铁板→mồi sắt/câu jig; 放血排酸→cắt tiết xả tanh), không dịch tên loài cá/đồ vật thành tên người, đảo câu tự nhiên như người Việt nói.\n';
  }
  return (
    'CHUYÊN GIA BẢN ĐỊA HÓA ĐA NGÔN NGỮ (TRUNG / ANH / NHẬT / HÀN → BIÊN KỊCH LỒNG TIẾNG VIỆT):\n' +
    '- Tiếng Trung: Việt hóa mượt khẩu ngữ Douyin/Bilibili, tiếng địa phương (管=được, 干啥=làm gì) & tiếng lóng (666→đỉnh quá/chất lừ, CẤM giữ số 666!), thuật ngữ đời sống/câu cá/ẩm thực; sửa từ đồng âm theo ảnh & ngữ cảnh.\n' +
    '- Tiếng Anh: đổi bị động sang chủ động, dịch thoát thành ngữ/tiếng lóng, xưng hô đối xứng tự nhiên, câu gọn bắt tai.\n' +
    '- Tiếng Nhật: đọc hết động từ/phủ định cuối câu, khôi phục chủ ngữ ẩn, chuyển kính ngữ sang vai vế Việt tự nhiên.\n' +
    '- Tiếng Hàn: chuyển kính ngữ/vai vế (oppa/hyung/unnie/sunbae) và cảm thán sang khẩu ngữ Việt mượt mà.\n'
  );
}

function isWhisperHallucination(text, noSpeechProb = 0) {
  const low = String(text || '').trim().toLowerCase();
  if (!low) return true;
  const bad = [
    'thank you.', 'thank you', 'thanks for watching.', 'thanks for watching!', 'thanks for watching',
    'thank you for watching.', 'thank you for watching!', 'subscribe to my channel', 'amara.org',
    'ご視聴ありがとうございました', 'ご視聴ありがとうございました。', 'チャンネル登録よろしくお願いします',
    'チャンネル登録お願いします', 'おやすみなさい', '字幕作成', '谢谢观看', '感谢观看',
  ];
  return bad.some((b) => low === b || (noSpeechProb > 0.35 && low.includes(b)));
}

/**
 * Snap Whisper segment start/end to ACTUAL first/last spoken word timestamps (fixes 3-5s early drift during silence/laughter!).
 */
export function refineWhisperSegmentsWithWords(whisperData, offset = 0, chunkCap = 9999) {
  const words = Array.isArray(whisperData?.words) ? whisperData.words : [];
  let wPtr = 0;
  const out = [];

  for (const s of (whisperData?.segments || [])) {
    const noSpeech = Number(s.no_speech_prob) || 0;
    const avgLogprob = Number.isFinite(Number(s.avg_logprob)) ? Number(s.avg_logprob) : -0.2;
    const compRatio = Number.isFinite(Number(s.compression_ratio)) ? Number(s.compression_ratio) : 1.0;
    const rawTxt = String(s.text || '').trim();
    if (!rawTxt || isWhisperHallucination(rawTxt, noSpeech)) continue;
    if (noSpeech > 0.78 && rawTxt.length < 18) continue;
    if (compRatio > 2.6 && noSpeech > 0.45) continue;
    if (noSpeech > 0.80 && avgLogprob < -0.95) continue;

    let rawStart = Number(s.start) || 0;
    let rawEnd = Math.max(rawStart + 0.25, Number(s.end) || (rawStart + 0.5));

    if (words.length) {
      while (wPtr < words.length && (Number(words[wPtr].end) || 0) < rawStart - 0.15) {
        wPtr++;
      }
      let firstW = null;
      let lastW = null;
      for (let k = wPtr; k < words.length; k++) {
        const ws = Number(words[k].start);
        const we = Number(words[k].end);
        if (!Number.isFinite(ws) || !Number.isFinite(we)) continue;
        if (ws > rawEnd + 0.15) break;
        if (we >= rawStart - 0.15 && ws <= rawEnd + 0.15) {
          if (firstW === null) firstW = ws;
          lastW = we;
        }
      }
      // Snap start forward when Whisper padded leading silence/music/laughter (> 0.22s early!)
      if (firstW !== null && firstW > rawStart + 0.22 && firstW < rawEnd - 0.15) {
        rawStart = Math.max(rawStart, firstW - 0.04);
      }
      if (lastW !== null && lastW > rawStart + 0.2 && lastW < rawEnd - 0.25) {
        rawEnd = Math.min(rawEnd, lastW + 0.12);
      }
    }

    const st = Math.max(offset, offset + rawStart);
    const en = Math.min(chunkCap, Math.max(st + 0.25, offset + rawEnd));
    out.push({ start: st, end: en, orig: rawTxt, lowConf: (avgLogprob < -0.60 || noSpeech > 0.45) });
  }
  return out;
}

/**
 * Merge fragmented short Whisper segments into complete sentences BEFORE translation
 * so the LLM always sees full context (never cuts off punchlines or splits clauses mid-thought!).
 */
export function mergeWhisperFragments(segs) {
  if (!Array.isArray(segs) || segs.length <= 1) return segs || [];
  const merged = [];
  for (const seg of segs) {
    if (!merged.length) {
      merged.push({ ...seg });
      continue;
    }
    const prev = merged[merged.length - 1];
    const gap = seg.start - prev.end;
    const prevEndsSentence = /[。！？.!?\n]$/.test(prev.orig);
    const combDur = seg.end - prev.start;
    const isCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(prev.orig);
    const maxChars = isCjk ? 34 : 78;
    const sep = isCjk ? '' : ' ';
    const combLen = prev.orig.length + sep.length + seg.orig.length;
    // Only merge genuinely tiny fragmented halves so 1-to-1 sentence timing stays razor-sharp!
    const prevShort = (prev.end - prev.start) < 1.4 || prev.orig.length < (isCjk ? 9 : 24);

    if (!prevEndsSentence && gap >= -0.08 && gap <= 0.22 && combDur <= 3.8 && combLen <= maxChars && prevShort) {
      prev.end = Math.max(prev.end, seg.end);
      prev.orig = `${prev.orig}${sep}${seg.orig}`.trim();
      prev.lowConf = Boolean(prev.lowConf || seg.lowConf);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Groq Whisper ASR (Auto-Chunked 4-min pieces + Word-Level Exact Sync + Fragment Merging!)
 * + High-IQ Vietnamese Translation (prefers Gemini Flash if key available, else top Groq 70B/120B models!)
 */
export async function translateWithGroq({ wavBlob, wavChunks = null, videoEl = null, durationSec, groqApiKey, geminiApiKey, styles, glossary = '', sourceLang = 'auto', multiSpeaker = false, autoSfx = false, viralHighlight = false, viralAutoEmoji = false, seriesMemory = null, onProgress, signal }) {
  const groqKeys = parseApiKeys(groqApiKey, 'groq');
  const geminiKeys = parseApiKeys(geminiApiKey, 'gemini');
  if (!groqKeys.length) throw new Error('Groq API Key không hợp lệ (phải bắt đầu bằng "gsk_...").');

  const reqLang = ['en', 'ja', 'zh'].includes(sourceLang) ? sourceLang : 'auto';
  const chunks = (Array.isArray(wavChunks) && wavChunks.length > 0)
    ? wavChunks
    : [{ startSec: 0, endSec: durationSec || 9999, blob: wavBlob }];

  const fmtMinSec = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let rawSegs = [];
  let detectedLangFromWhisper = '';

  for (let ci = 0; ci < chunks.length; ci++) {
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    const ch = chunks[ci];
    const basePct = 16 + Math.round((ci / chunks.length) * 16);
    onProgress?.(
      basePct,
      chunks.length > 1
        ? `⚡ Groq Whisper đang nghe đoạn ${ci + 1}/${chunks.length} (${fmtMinSec(ch.startSec)}–${fmtMinSec(ch.endSec)})...`
        : '⚡ Groq Whisper đang nghe chép giọng nói...'
    );

    let whisperData = null;
    let lastErr = null;
    for (const key of groqKeys) {
      // v8.0.5: Full 32-layer whisper-large-v3 FIRST (far fewer Chinese dialect/outdoor homophone errors than turbo!)
      for (const model of ['whisper-large-v3', 'whisper-large-v3-turbo']) {
        if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
        try {
          const fd = new FormData();
          fd.append('file', ch.blob, `audio_${ci + 1}.wav`);
          fd.append('model', model);
          fd.append('response_format', 'verbose_json');
          fd.append('timestamp_granularities[]', 'segment');
          fd.append('timestamp_granularities[]', 'word');
          fd.append('temperature', '0');
          if (reqLang === 'en') {
            fd.append('language', 'en');
            fd.append('prompt', "Hello, let's check this out carefully.");
          } else if (reqLang === 'ja') {
            fd.append('language', 'ja');
            fd.append('prompt', 'こんにちは。今日はよろしくお願いします。');
          } else if (reqLang === 'zh') {
            fd.append('language', 'zh');
            fd.append('prompt', '这是一段清晰的中文日常对话与解说视频，请准确转写口语和标点符号。');
          }

          // v8.0.5: 32s timeout guard on whisper-large-v3 so full v3 finishes cleanly without dropping to turbo early!
          const modelAc = new AbortController();
          const onParentAbort = () => modelAc.abort();
          if (signal) signal.addEventListener('abort', onParentAbort, { once: true });
          const modelTimer = setTimeout(() => modelAc.abort(), model === 'whisper-large-v3' ? 32000 : 40000);
          let r;
          try {
            r = await fetchWithRetry('https://api.groq.com/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: { Authorization: `Bearer ${key}` },
              body: fd,
              signal: modelAc.signal,
            }, model === 'whisper-large-v3' ? 1 : 2);
          } finally {
            clearTimeout(modelTimer);
            if (signal) signal.removeEventListener('abort', onParentAbort);
          }
          if (r.status === 401 || r.status === 403) {
            lastErr = new Error('Groq API Key không hợp lệ hoặc đã hết hạn! Hãy kiểm tra lại mã "gsk_..." tại console.groq.com/keys.');
            break;
          }
          if (!r.ok) {
            const t = await r.text();
            lastErr = new Error(`Whisper ${model} (${r.status}): ${t.slice(0, 150)}`);
            continue;
          }
          whisperData = await r.json();
          break;
        } catch (e) {
          if (signal?.aborted || String(e?.message || '').includes('Đã hủy')) throw new Error('Đã hủy tác vụ.');
          lastErr = (e?.name === 'AbortError') ? new Error(`Whisper ${model} quá chậm (timeout), đang chuyển dự phòng...`) : e;
        }
      }
      if (whisperData) break;
    }

    if (!whisperData) throw lastErr || new Error(`Groq Whisper không nhận diện được đoạn ${ci + 1}/${chunks.length}.`);
    if (!detectedLangFromWhisper && whisperData.language) {
      detectedLangFromWhisper = String(whisperData.language).toLowerCase();
    }

    const offset = Number(ch.startSec) || 0;
    const chunkCap = Math.min(durationSec || 9999, (Number(ch.endSec) || (durationSec || 9999)) + 0.5);
    const segs = refineWhisperSegmentsWithWords(whisperData, offset, chunkCap);

    if (!segs.length && whisperData.text?.trim()) {
      segs.push({ start: offset, end: Math.min(durationSec || (offset + 5), ch.endSec || (offset + 5)), orig: whisperData.text.trim() });
    }
    rawSegs.push(...segs);
  }

  rawSegs = mergeWhisperFragments(rawSegs);

  if (!rawSegs.length) {
    throw new Error('Không nghe thấy lời thoại trong video. Nếu video chỉ có chữ trên hình, hãy dùng Gemini API Key + bật "Đọc chữ trên hình"!');
  }

  const preferGeminiTranslate = geminiKeys.length > 0;
  onProgress?.(32, `💬 Đã nghe chép ${rawSegs.length} câu — đang dịch liền mạch${preferGeminiTranslate ? ' (Gemini AI)' : ''}...`);

  const detectedLang = reqLang !== 'auto' ? reqLang : (detectedLangFromWhisper || 'auto');
  const langInst = buildSourceLangInstruction(detectedLang);
  const styleInst = buildStyleInstruction(styles);
  const glossInst = buildGlossaryInstruction(glossary);
  const seriesInst = buildSeriesMemoryInstruction(seriesMemory);
  const sfxInst = buildSfxPromptInstruction(autoSfx);
  const viralInst = buildViralPromptInstruction({ highlightKeywords: viralHighlight, autoEmoji: viralAutoEmoji });
  const multiInst = multiSpeaker
    ? `CHẾ ĐỘ ĐA GIỌNG NAM/NỮ: Bắt đầu MỖI câu dịch bằng thẻ "[M] " nếu người đang nói là NAM, hoặc "[F] " nếu người đang nói là NỮ. QUAN TRỌNG: Nếu video là 1 người kể chuyện / review / thuyết minh thì GIỮ ĐÚNG 1 THẺ DUY NHẤT xuyên suốt toàn bộ video (KHÔNG tự ý đổi qua lại giữa [M] và [F] chỉ vì câu nhắc tới đàn ông hay phụ nữ!). Chỉ đổi thẻ khi thực sự có 2 nhân vật đối thoại trực tiếp.\n`
    : '';
const ACCURACY_PROMPT_RULES =
  `- ƯU TIÊN SỐ 1 LÀ CHỮ PHỤ ĐỀ GỐC TRÊN ẢNH: Khi có ảnh lưới đính kèm, PHẢI nhìn kỹ từng ô #k để đọc chính xác phụ đề gốc trên màn hình, BỎ QUA mọi câu Whisper nghe nhầm tiếng địa phương/nhạc nền/lặp ảo giác (VD: 管管管=được luôn, 连个渺茫的机会也没有了=ngay cả cơ hội mong manh cũng không còn, 都为人父母=đều là bậc làm cha làm mẹ, 希望这种公益一直走下去=hy vọng việc thiện nguyện này mãi tiếp tục). TUYỆT ĐỐI không bịa chuyện lệch hình ảnh!\n` +
  `- KHÓA CỨNG XƯNG HÔ 2 CHIỀU ĐỐI XỨNG: Nếu A gọi B là "anh/đại ca" & xưng "em" thì B đáp lại PHẢI xưng "anh" & gọi A là "em/chú em" (CẤM B gọi A là "ông/chàng trai/cậu", CẤM trộn 2 vai trong 1 câu kiểu "ông ... em"!). Khi nói với cô/dì lớn tuổi hơn, khóa duy nhất 1 cách gọi xuyên suốt cảnh (CẤM câu trước "dì", câu sau "các bác").\n` +
  `- TỐI ƯU ĐỌC LỒNG TIẾNG TTS: Không giữ số lóng (đổi 666 → đỉnh quá/chất lừ), viết mượt tên công nghệ/sản phẩm cho giọng Việt đọc tự nhiên, giữ chuẩn 100% mốc năm/số tiền/số liệu gốc.\n` +
  `- Thẻ nhấn mạnh {{...}}: CHỈ dùng ở 15–20% câu THỰC SỰ ĐẮT GIÁ/con số quan trọng; mở VÀ đóng trọn vẹn cặp {{...}} quanh 1 cụm 1–3 từ trên CÙNG một dòng (VD: {{53 tệ}}), KHÔNG bọc đại từ/từ phổ thông ({{anh}}, {{em}}, {{con cá}}, {{sai rồi}}), tuyệt đối không tạo thẻ cụt hay lồng nhau.\n` +
  `- Thẻ [SFX:<id>]: chỉ dùng ID có trong danh sách hỗ trợ, viết đủ ngoặc vuông, không tự bịa ID mới, mật độ tối đa khoảng 1–2 SFX mỗi 15–20 giây (nếu không được yêu cầu thì không chèn).\n`;

  const sysPrompt =
    `Bạn là biên kịch lồng tiếng phim & TikTok/YouTube hàng đầu Việt Nam.\n` +
    langInst +
    `YÊU CẦU PHONG CÁCH: ${styleInst}\n` +
    seriesInst +
    glossInst +
    multiInst +
    sfxInst +
    viralInst +
    `QUY TẮC BẮT BUỘC:\n` +
    ACCURACY_PROMPT_RULES +
    `- Đọc liền mạch toàn bộ đoạn thoại rồi dịch KHỚP 1-1 ĐỦ từng dòng đúng số thứ tự [1], [2], ... (TUYỆT ĐỐI KHÔNG gộp dòng, KHÔNG nhảy dòng, KHÔNG bỏ sót vế câu hay đoạn kết câu).\n` +
    `- CÂN ĐỘ DÀI KHỚP SỐ GIÂY (trong ngoặc ví dụ (2.1s)): giữ câu tiếng Việt gãy gọn (~3.5–4.5 chữ/giây, KHÔNG viết dài dòng lan man vượt thời lượng câu gốc để lồng tiếng khớp từng câu với video!).\n` +
    `- Tự sửa lỗi nghe nhầm từ đồng âm của Whisper dựa vào ngữ cảnh phim/truyện (VD: tên phim, tên nhân vật, điển tích, thành ngữ).\n` +
    `- Giữ ĐỒNG NHẤT 100% văn phong, nhịp kể, tên nhân vật và cách xưng hô xuyên suốt TỪ ĐẦU ĐẾN CUỐI video (KHÔNG đổi giọng văn hay xưng hô giữa các đoạn).\n` +
    `- Diễn đạt 100% văn nói tiếng Việt tự nhiên, gãy gọn, đặt dấu , ? ! đúng nhịp lấy hơi cho lồng tiếng AI. Tuyệt đối KHÔNG để sót từ tiếng Anh khó đọc (đổi "series" -> "loạt phim", "boss" -> "ông trùm", "5-5" -> "năm năm" hoặc "50/50").\n` +
    `- Không giải thích, không thêm lời bình luận, không lặp lại phần (2.1s), không để sót chữ Trung/Nhật/Hàn chưa dịch.\n` +
    `- Xuất đúng định dạng:\n[1] ${multiSpeaker ? '[M] ' : ''}Câu tiếng Việt 1\n[2] ${multiSpeaker ? '[F] ' : ''}Câu tiếng Việt 2`;

  const batchSize = preferGeminiTranslate ? 24 : 28;
  const translatedCues = [];
  const pinnedState = { geminiModel: null, groqModel: null, resolvedGeminiModels: null, geminiFailedCount: 0 };

  const runTranslateCall = async (uPrompt, batchFrames = null) => {
    // v8.0.5: Keep Gemini Vision alive across transient hiccups (only disable after 3 consecutive fails!)
    const useGem = preferGeminiTranslate && pinnedState.geminiFailedCount < 3;
    if (useGem) {
      try {
        const parts = [];
        if (Array.isArray(batchFrames) && batchFrames.length) {
          for (const f of batchFrames) {
            if (f.label) parts.push({ text: f.label });
            parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.b64 } });
          }
        }
        parts.push({ text: `${sysPrompt}\n\n${uPrompt}` });
        const res = await callGeminiJsonOrText(
          geminiKeys,
          [{ parts }],
          signal,
          pinnedState
        );
        pinnedState.geminiFailedCount = 0;
        return res;
      } catch (e) {
        if (signal?.aborted || String(e?.message || '').includes('Đã hủy')) throw e;
        pinnedState.geminiFailedCount++;
        return await callGroqChat(groqKeys, sysPrompt, uPrompt, signal, pinnedState);
      }
    }
    return await callGroqChat(groqKeys, sysPrompt, uPrompt, signal, pinnedState);
  };

  // v8.0.5 Pass 0: Global Cast, Role & Symmetrical Pronoun Lock across the entire video BEFORE Batch 0!
  let castBible = '';
  if (rawSegs.length >= 8) {
    onProgress?.(33, '🎭 Đang phân tích nhân vật & khóa xưng hô toàn video...');
    try {
      castBible = await analyzeCastAndPronounsWeb({
        rawSegs, videoEl, durationSec, geminiKeys, groqKeys, styles, pinnedState, signal,
      });
    } catch {
      castBible = '';
    }
  }

  for (let start = 0; start < rawSegs.length; start += batchSize) {
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    const slice = rawSegs.slice(start, start + batchSize);
    // Pick up to 6 substantive anchor lines (>= 16 chars) from Batch 1 instead of short "Dạ vâng"/"Hả?"!
    const anchorLines = translatedCues.length > 6
      ? translatedCues.slice(0, 24).map((c) => c.text).filter((t) => t && t.length >= 16).slice(0, 6)
      : [];
    const prevTail = translatedCues.slice(-6).map((c) => c.text).filter(Boolean);
    const ctxParts = [];
    if (castBible) {
      ctxParts.push(`(BẢNG KHÓA VAI VẾ & XƯNG HÔ TOÀN VIDEO — BẮT BUỘC TUÂN THỦ 100%, CẤM ĐỔI XƯNG HÔ:\n${castBible})`);
    }
    if (anchorLines.length) {
      ctxParts.push(`(MẪU VĂN PHONG & XƯNG HÔ ĐẦU VIDEO — giữ đúng giọng điệu này:\n- ${anchorLines.join('\n- ')})`);
    }
    if (prevTail.length) {
      ctxParts.push(`(6 CÂU VỪA DỊCH NGAY TRƯỚC ĐÓ — chỉ tham khảo để nối ý & đồng nhất nhân vật, KHÔNG dịch lại:\n- ${prevTail.join('\n- ')})`);
    }

    // v8.0.5: Build crisp UN-SQUASHED 2x4 Subtitle OCR Grids (#1..#N) + 1 scene overview
    let batchFrames = null;
    if (preferGeminiTranslate && pinnedState.geminiFailedCount < 3 && videoEl && videoEl.readyState >= 2 && durationSec > 0) {
      try {
        batchFrames = await buildBatchSubtitleContactSheets(videoEl, slice, durationSec, signal);
      } catch {
        batchFrames = null;
      }
    }
    if (batchFrames && batchFrames.length) {
      ctxParts.unshift(`(LƯỚI ẢNH PHỤ ĐỀ GỐC SẮC NÉT ĐÍNH KÈM — ƯU TIÊN SỐ 1: Ảnh đầu là toàn cảnh; các ảnh lưới sau chứa từng ô cắt sắc nét đánh nhãn vàng #1..#${slice.length} khớp 1-1 với câu [1]..[${slice.length}]! Với mỗi câu [k], hãy NHÌN KỸ ô #k (và liếc ô liền kề #k-1/#k+1 nếu lệch 0.3s): nếu ô có chữ phụ đề gốc trên video thì BẮT BUỘC ĐỌC & DỊCH THEO CHỮ TRÊN ẢNH, vứt bỏ mọi câu Whisper nghe nhầm tiếng địa phương/nhạc nền/lặp ảo giác!)`);
    }

    const contextHeader = ctxParts.length
      ? `${ctxParts.join('\n')}\n\nDỊCH TIẾP ĐÚNG ${slice.length} CÂU SAU (đánh số lại từ [1] đến [${slice.length}], KHÔNG in lại số giây hay mốc giờ):\n`
      : `DỊCH ĐÚNG ${slice.length} CÂU SAU (KHÔNG in lại số giây hay mốc giờ):\n`;
    const formatSliceLines = (arr) => arr.map((s, i) => {
      const sec = Math.max(0.5, (Number(s.end) || 0) - (Number(s.start) || 0)).toFixed(1);
      const tLbl = fmtMinSec(Math.max(0, Number(s.start) || 0));
      const flag = s.lowConf ? ' [nghi nghe nhầm]' : '';
      return `[${i + 1}] (${tLbl}, ${sec}s)${flag} ${s.orig}`;
    }).join('\n');
    const userPrompt = contextHeader + formatSliceLines(slice);

    const outText = await runTranslateCall(userPrompt, batchFrames);
    let parsedBatch = parseNumberedLinesDetailed(outText, slice.length, start + 1);
    let lines = parsedBatch.lines;

    // If LLM shifted/merged lines (< 82% exact numbered alignment), automatically split-retry into tight 10-line chunks!
    if (slice.length > 8 && parsedBatch.matched < Math.ceil(slice.length * 0.82)) {
      const repairedAll = [];
      for (let subOff = 0; subOff < slice.length; subOff += 10) {
        const subSlice = slice.slice(subOff, subOff + 10);
        try {
          const subPrompt = `DỊCH ĐÚNG ${subSlice.length} CÂU SAU (khớp 1-1 từng số thứ tự [1]..[${subSlice.length}], KHÔNG gộp dòng, KHÔNG in lại số giây):\n` + formatSliceLines(subSlice);
          const subOut = await runTranslateCall(subPrompt);
          const subLines = parseNumberedLines(subOut, subSlice.length, 1);
          repairedAll.push(...subLines);
        } catch {
          repairedAll.push(...lines.slice(subOff, subOff + subSlice.length));
        }
      }
      if (repairedAll.length === slice.length) lines = repairedAll;
    }

    // Auto-repair pass: if any line was skipped or still has untranslated CJK/foreign text, re-translate ONLY those lines!
    const badIdxs = [];
    for (let i = 0; i < slice.length; i++) {
      if (needsLineRepair(lines[i], slice[i].orig)) badIdxs.push(i);
    }
    if (badIdxs.length > 0 && badIdxs.length <= slice.length) {
      try {
        const repSlice = badIdxs.map((bi) => slice[bi]);
        let repFrames = null;
        if (preferGeminiTranslate && pinnedState.geminiFailedCount < 3 && videoEl && videoEl.readyState >= 2 && durationSec > 0) {
          try {
            repFrames = await buildBatchSubtitleContactSheets(videoEl, repSlice, durationSec, signal);
          } catch {
            repFrames = null;
          }
        }
        const repairPrompt =
          `${castBible ? `(BẢNG KHÓA XƯNG HÔ TOÀN VIDEO:\n${castBible})\n` : ''}` +
          `${multiInst}Một số dòng bị sót, còn chữ nước ngoài, số lóng 666 hoặc trộn xưng hô sai ("ông ... em"). Hãy sửa dịch CHUẨN 100% khẩu ngữ tiếng Việt tự nhiên, đúng chữ trên ô ảnh #k nếu có (KHÔNG in lại số giây) ĐÚNG ${badIdxs.length} dòng sau:\n` +
          badIdxs.map((bi, ri) => `[${ri + 1}] (${Math.max(0.5, slice[bi].end - slice[bi].start).toFixed(1)}s) ${slice[bi].orig}`).join('\n');
        const repOut = await runTranslateCall(repairPrompt, repFrames);
        const repLines = parseNumberedLines(repOut, badIdxs.length, 1);
        for (let ri = 0; ri < badIdxs.length; ri++) {
          if (repLines[ri] && !needsLineRepair(repLines[ri], slice[badIdxs[ri]].orig)) {
            lines[badIdxs[ri]] = repLines[ri];
          }
        }
      } catch {}
    }

    for (let i = 0; i < slice.length; i++) {
      const cleanedObj = cleanTranslatedCue(lines[i], multiSpeaker, viralHighlight);
      const fallbackSafe = (!cleanedObj.text && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(slice[i].orig))
        ? cleanTranslatedCueText(slice[i].orig, false, false)
        : cleanedObj.text;
      if (!fallbackSafe) continue;
      translatedCues.push({
        start: slice[i].start,
        end: slice[i].end,
        text: fallbackSafe,
        orig: slice[i].orig,
        ...(cleanedObj.sfx ? { sfx: cleanedObj.sfx } : {}),
      });
    }

    const pct = 32 + Math.round(((start + slice.length) / rawSegs.length) * 20);
    onProgress?.(pct, `💬 Đã dịch ${Math.min(start + slice.length, rawSegs.length)}/${rawSegs.length} câu...`);
  }

  let finalCues = applyGlossaryToCues(translatedCues, glossary);
  if (multiSpeaker) finalCues = stabilizeMultiSpeakerTags(finalCues);
  return {
    cues: finalCues,
    srt: formatSrt(finalCues),
    engine: preferGeminiTranslate ? 'groq+gemini' : 'groq',
  };
}

/**
 * v8.0.5 Pass 0: Global Cast, Role & Symmetrical Pronoun Lock across the ENTIRE video BEFORE Batch 0.
 */
async function analyzeCastAndPronounsWeb({ rawSegs, videoEl, durationSec, geminiKeys, groqKeys, styles, pinnedState, signal }) {
  if (!Array.isArray(rawSegs) || rawSegs.length < 6) return '';
  const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const samples = [];
  const headN = Math.min(22, rawSegs.length);
  for (let i = 0; i < headN; i++) samples.push(`- [${fmtT(rawSegs[i].start || 0)}] ${rawSegs[i].orig}`);
  if (rawSegs.length > headN) {
    const extra = Math.min(26, rawSegs.length - headN);
    for (let k = 0; k < extra; k++) {
      const idx = headN + Math.floor((k * (rawSegs.length - headN)) / extra);
      if (idx < rawSegs.length) samples.push(`- [${fmtT(rawSegs[idx].start || 0)}] ${rawSegs[idx].orig}`);
    }
  }
  const prompt =
    `Bạn là đạo diễn lồng tiếng Việt Nam. Đọc nhanh mẫu thoại trích từ ĐẦU–GIỮA–CUỐI video (kèm ảnh nếu có) rồi lập BẢNG KHÓA VAI VẾ & XƯNG HÔ CỐ ĐỊNH cho toàn bộ video.\n` +
    `Phong cách: ${(Array.isArray(styles) ? styles.join(',') : styles) || 'modern'}.\n\n` +
    `MẪU THOẠI:\n${samples.join('\n')}\n\n` +
    `YÊU CẦU NGẮN GỌN (tối đa 7 dòng gạch đầu dòng bằng tiếng Việt, KHÔNG giải thích thừa):\n` +
    `1. Chủ đề & bối cảnh thật (1 câu ngắn).\n` +
    `2. Nhân vật & CẶP XƯNG HÔ 2 CHIỀU ĐỐI XỨNG KHÓA CỨNG (VD: A gọi B là "anh" & xưng "em" thì B PHẢI xưng "anh" & gọi A là "em/chú em" — CẤM B gọi A là "ông/chàng trai"; nhân vật phụ như cô/dì dùng duy nhất 1 cách gọi; lời kể 1 mình cho khán giả dùng "mình – mọi người").\n` +
    `3. Thuật ngữ/tên riêng/tiếng địa phương cần Việt hóa chuẩn (tránh dịch sai tên cá/món ăn thành tên người).\n` +
    `CHỈ TRẢ VỀ JSON: {"bible":"..."}`;

  let raw = '';
  if (geminiKeys.length) {
    try {
      const parts = [];
      if (videoEl && videoEl.readyState >= 2 && durationSec > 2) {
        try {
          const ov = await sampleVisionFrames(videoEl, durationSec, 2, signal);
          for (const f of ov) {
            parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.b64 } });
          }
        } catch {}
      }
      parts.push({ text: prompt });
      raw = await callGeminiJsonOrText(geminiKeys, [{ parts }], signal, pinnedState);
    } catch {}
  }
  if (!raw && groqKeys.length) {
    try {
      raw = await callGroqChat(groqKeys, 'Chỉ xuất JSON {"bible":"..."} bằng tiếng Việt có dấu UTF-8.', prompt, signal, pinnedState);
    } catch {}
  }
  if (!raw) return '';
  try {
    const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s >= 0 && e > s) {
      const obj = JSON.parse(cleaned.slice(s, e + 1));
      const b = String(obj.bible || '').trim();
      if (b.length >= 16) return b.slice(0, 950);
    }
  } catch {}
  return '';
}

/**
 * v8.0.5: Build crisp UN-SQUASHED per-line Subtitle OCR Grids (#1..#N) + 1 scene overview!
 * Portrait (h > w): crops y=52%..88% into 480x280 cells in a 2-col x 4-row grid (960x1120 near-square, ~18-20px Chinese chars!).
 * Landscape (w >= h): crops y=68%..96% into 800x148 cells in a 1-col x 6-row grid (800x888 near-square!).
 */
async function buildBatchSubtitleContactSheets(videoEl, slice, durationSec, signal = null) {
  if (!videoEl || !Array.isArray(slice) || !slice.length || !(durationSec > 0)) return [];
  const vw = videoEl.videoWidth || 480;
  const vh = videoEl.videoHeight || 854;
  const isPortrait = vh > vw;
  const cellW = isPortrait ? 480 : 800;
  const cellH = isPortrait ? 280 : 148;
  const cols = isPortrait ? 2 : 1;
  const rowsPerSheet = isPortrait ? 4 : 6;
  const perSheet = cols * rowsPerSheet;
  const cropY = Math.max(0, Math.round(vh * (isPortrait ? 0.52 : 0.68)));
  const cropH = Math.max(24, Math.min(vh - cropY, Math.round(vh * (isPortrait ? 0.36 : 0.28))));

  const wasPaused = videoEl.paused;
  const origT = videoEl.currentTime || 0;
  try { if (!wasPaused) videoEl.pause(); } catch {}

  const seekTo = async (t) => {
    const safeT = Math.min(Math.max(0.05, durationSec - 0.08), Math.max(0.05, t));
    if (Math.abs((videoEl.currentTime || 0) - safeT) < 0.025) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        videoEl.removeEventListener('seeked', finish);
        resolve();
      };
      const timer = setTimeout(finish, 900);
      videoEl.addEventListener('seeked', finish, { once: true });
      try { videoEl.currentTime = safeT; } catch { finish(); }
    });
  };

  const results = [];
  let sceneB64 = '';
  const midIdx = Math.floor(slice.length / 2);
  const sheetCanvas = document.createElement('canvas');
  const sCtx = sheetCanvas.getContext('2d');
  const ovCanvas = document.createElement('canvas');
  const ovScale = Math.min(1, 448 / Math.max(vw, vh));
  ovCanvas.width = Math.max(160, Math.round(vw * ovScale));
  ovCanvas.height = Math.max(160, Math.round(vh * ovScale));
  const ovCtx = ovCanvas.getContext('2d');

  try {
    for (let sStart = 0; sStart < slice.length; sStart += perSheet) {
      if (signal?.aborted) break;
      const count = Math.min(perSheet, slice.length - sStart);
      const actualRows = Math.ceil(count / cols);
      sheetCanvas.width = cols * cellW;
      sheetCanvas.height = actualRows * cellH;
      sCtx.fillStyle = '#101014';
      sCtx.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height);

      let drawn = 0;
      for (let k = 0; k < count; k++) {
        if (signal?.aborted) break;
        const idx = sStart + k;
        const seg = slice[idx];
        const st = Number(seg.start) || 0;
        const en = Math.max(st + 0.12, Number(seg.end) || (st + 0.5));
        const t = Math.min(en - 0.08, st + (en - st) * 0.55);
        await seekTo(t >= st ? t : (st + en) * 0.5);
        try {
          if (idx === midIdx && !sceneB64) {
            ovCtx.drawImage(videoEl, 0, 0, ovCanvas.width, ovCanvas.height);
            sceneB64 = ovCanvas.toDataURL('image/jpeg', 0.72).split(',')[1] || '';
          }
          const r = Math.floor(k / cols);
          const c = k % cols;
          const x0 = c * cellW;
          const y0 = r * cellH;
          sCtx.drawImage(videoEl, 0, cropY, vw, cropH, x0, y0, cellW, cellH);
          const lbl = `#${idx + 1}`;
          sCtx.font = 'bold 28px sans-serif';
          const tw = sCtx.measureText(lbl).width;
          sCtx.fillStyle = 'rgba(0,0,0,0.9)';
          sCtx.fillRect(x0 + 4, y0 + 4, tw + 18, 36);
          sCtx.fillStyle = '#ffe800';
          sCtx.fillText(lbl, x0 + 13, y0 + 31);
          drawn++;
        } catch {}
      }
      if (drawn > 0) {
        sCtx.strokeStyle = '#ffd200';
        sCtx.lineWidth = 3;
        for (let r = 1; r < actualRows; r++) {
          sCtx.beginPath();
          sCtx.moveTo(0, r * cellH);
          sCtx.lineTo(sheetCanvas.width, r * cellH);
          sCtx.stroke();
        }
        for (let c = 1; c < cols; c++) {
          sCtx.beginPath();
          sCtx.moveTo(c * cellW, 0);
          sCtx.lineTo(c * cellW, sheetCanvas.height);
          sCtx.stroke();
        }
        const b64 = sheetCanvas.toDataURL('image/jpeg', 0.78).split(',')[1] || '';
        if (b64.length > 500) {
          results.push({
            label: `[Lưới ảnh phụ đề gốc sắc nét #${sStart + 1} đến #${sStart + count} (${cols} cột × ${actualRows} hàng) — ĐỌC CHỮ PHỤ ĐỀ GỐC TRONG TỪNG Ô #k!]`,
            b64,
          });
        }
      }
    }
    if (sceneB64 && sceneB64.length > 400) {
      results.unshift({ label: '[Ảnh toàn cảnh bối cảnh đoạn video (nhìn rõ nhân vật, tuổi tác & hoàn cảnh)]', b64: sceneB64 });
    }
  } finally {
    // Release canvas backing stores immediately for iPhone Safari RAM safety
    sheetCanvas.width = 1; sheetCanvas.height = 1;
    ovCanvas.width = 1; ovCanvas.height = 1;
    try { videoEl.currentTime = origT; } catch {}
  }
  return results;
}

/**
 * Sample a few lightweight JPEG frames from video for Gemini Vision subtitle reading
 */
async function sampleVisionFrames(videoEl, durationSec, maxFrames = 10, signal = null) {
  const frames = [];
  const count = Math.max(2, Math.min(maxFrames, Math.ceil(durationSec / 6)));
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 512 / Math.max(videoEl.videoWidth || 512, videoEl.videoHeight || 512));
  canvas.width = Math.max(160, Math.round((videoEl.videoWidth || 512) * scale));
  canvas.height = Math.max(160, Math.round((videoEl.videoHeight || 512) * scale));
  const ctx = canvas.getContext('2d');

  for (let i = 0; i < count; i++) {
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    const t = Math.min(Math.max(0.2, durationSec - 0.2), ((i + 0.5) / count) * durationSec);
    if (Math.abs((videoEl.currentTime || 0) - t) >= 0.01) {
      await new Promise((resolve, reject) => {
        let done = false;
        let timer = 0;
        const cleanup = () => {
          clearTimeout(timer);
          videoEl.removeEventListener('seeked', onSeeked);
          signal?.removeEventListener('abort', onAbort);
        };
        const onSeeked = () => {
          if (done) return;
          done = true;
          cleanup();
          resolve();
        };
        const onAbort = () => {
          if (done) return;
          done = true;
          cleanup();
          reject(new Error('Đã hủy tác vụ.'));
        };
        timer = setTimeout(onSeeked, 2500);
        videoEl.addEventListener('seeked', onSeeked, { once: true });
        signal?.addEventListener('abort', onAbort, { once: true });
        try {
          videoEl.currentTime = t;
        } catch {
          onSeeked();
        }
      });
    }
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const b64 = canvas.toDataURL('image/jpeg', 0.65).split(',')[1];
    if (b64) frames.push({ time: t.toFixed(1), b64 });
  }
  return frames;
}

/**
 * Format client-side VAD speech intervals cleanly as a timestamp guide for Gemini Direct Audio.
 */
function formatSpeechGuide(intervals, maxItems = 18) {
  if (!Array.isArray(intervals) || !intervals.length) return '';
  const list = intervals.slice(0, maxItems).map((iv) => `${iv.start.toFixed(1)}s–${iv.end.toFixed(1)}s`);
  return `MỐC PHÁT HIỆN TIẾNG NÓI THẬT TRONG ĐOẠN AUDIO NÀY (dùng để căn đúng giây bắt đầu/kết thúc, KHÔNG bịa lời ở khoảng im lặng): ${list.join(', ')}.\n`;
}

/**
 * Post-align Gemini SRT cues to the chunk's real bounds & detected speech onsets.
 * Also guards against Gemini accidentally returning global video timestamps instead of 0-based chunk timestamps!
 */
function alignGeminiChunkCues(parsed, localSpeech, offset, chDur, durationSec, multiSpeaker = false, keepHighlights = false) {
  if (!Array.isArray(parsed) || !parsed.length) return [];
  const cap = Math.min(durationSec || (offset + chDur), offset + chDur + 0.35);

  // Detect if Gemini accidentally emitted global timestamps (already including offset) on chunk 2+
  const usesGlobalTime = offset > 15 && parsed[0].start >= offset - 3.0 && parsed[parsed.length - 1].start <= cap + 4.0;
  const localCues = [];
  let prevNormKey = '';
  let repeatCount = 0;
  for (const c of parsed) {
    let text = String(c.text || '').trim();
    let orig = '';
    if (text.includes('|||')) {
      const sp = text.split('|||');
      orig = sp[0].trim();
      text = sp.slice(1).join(' ').trim();
    }
    const cleanedObj = cleanTranslatedCue(text, multiSpeaker, keepHighlights);
    text = cleanedObj.text;
    if (!text) continue;
    // Drop Gemini audio-loop hallucinations (3+ identical consecutive lines during music/silence!)
    const normKey = extractSpeakerTag(stripHighlightMarkers(text)).text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (normKey && normKey === prevNormKey) {
      repeatCount++;
      if (repeatCount >= 2) continue;
    } else {
      prevNormKey = normKey;
      repeatCount = 0;
    }
    let ls = usesGlobalTime ? (c.start - offset) : c.start;
    let le = usesGlobalTime ? (c.end - offset) : c.end;
    if (ls < 0) ls = 0;
    if (ls >= chDur - 0.15) continue;
    le = Math.max(ls + 0.35, Math.min(chDur, le));
    localCues.push({ start: ls, end: le, text, orig, ...(cleanedObj.sfx ? { sfx: cleanedObj.sfx } : {}) });
  }
  if (!localCues.length) return [];

  // Gently snap cue starts that land inside silence forward to actual detected speech onset (fixes early drift!)
  if (Array.isArray(localSpeech) && localSpeech.length) {
    for (let i = 0; i < localCues.length; i++) {
      const cur = localCues[i];
      const insideSpeech = localSpeech.some((iv) => cur.start >= iv.start - 0.18 && cur.start <= iv.end + 0.12);
      if (!insideSpeech) {
        const nextIv = localSpeech.find((iv) => iv.start > cur.start + 0.18 && iv.start <= cur.start + 1.35 && iv.start < cur.end - 0.25);
        if (nextIv) {
          cur.start = Math.max(cur.start, nextIv.start - 0.04);
          if (cur.end < cur.start + 0.4) cur.end = Math.min(chDur, Math.max(cur.start + 0.45, nextIv.end));
        }
      }
    }
  }

  // Enforce strict monotonic, non-overlapping cues in global video coordinates
  const out = [];
  for (const c of localCues) {
    let st = Math.max(offset, Math.min(cap - 0.25, offset + c.start));
    if (out.length && st < out[out.length - 1].end) {
      // Trim previous cue end slightly if overlap is minor, otherwise bump current start cleanly
      const prev = out[out.length - 1];
      if (st - prev.start >= 0.45) {
        prev.end = Math.max(prev.start + 0.35, st - 0.02);
      } else {
        st = Math.min(cap - 0.25, prev.end + 0.02);
      }
    }
    const en = Math.max(st + 0.30, Math.min(cap, offset + c.end));
    if (en > st + 0.05) {
      out.push({ start: st, end: en, text: c.text, orig: c.orig, ...(c.sfx ? { sfx: c.sfx } : {}) });
    }
  }
  return out;
}

/**
 * Gemini Direct Multimodal Audio (+ optional Vision frames) -> Vietnamese SRT
 * Uses 35s silence-aligned chunks + VAD speech onset anchors so Gemini NEVER drifts or merges sentences!
 */
export async function translateWithGemini({ wavBlob, wavChunks = null, geminiChunks = null, speechIntervals = null, videoEl, durationSec, geminiApiKey, styles, glossary = '', sourceLang = 'auto', preferVision, multiSpeaker = false, bilingual = false, autoSfx = false, viralHighlight = false, viralAutoEmoji = false, seriesMemory = null, onProgress, signal }) {
  const geminiKeys = parseApiKeys(geminiApiKey, 'gemini');
  if (!geminiKeys.length) {
    throw new Error('Gemini API Key không đúng định dạng! Key Gemini chuẩn bắt đầu bằng "AIza..." hoặc "AQ...." lấy tại aistudio.google.com/apikey.');
  }

  const langInst = buildSourceLangInstruction(sourceLang);
  const styleInst = buildStyleInstruction(styles);
  const glossInst = buildGlossaryInstruction(glossary);
  const seriesInst = buildSeriesMemoryInstruction(seriesMemory);
  const sfxInst = buildSfxPromptInstruction(autoSfx);
  const viralInst = buildViralPromptInstruction({ highlightKeywords: viralHighlight, autoEmoji: viralAutoEmoji });
  const multiInst = multiSpeaker
    ? `CHẾ ĐỘ ĐA GIỌNG NAM/NỮ: Bắt đầu MỖI câu tiếng Việt bằng thẻ "[M] " nếu giọng người nói thật trong âm thanh là NAM, hoặc "[F] " nếu là NỮ. Nếu chỉ có 1 người kể chuyện thì giữ ĐÚNG 1 THẺ xuyên suốt toàn bộ video.\n`
    : '';
  const biInst = bilingual
    ? `CHẾ ĐỘ SONG NGỮ: Mỗi block SRT xuất ĐÚNG 1 dòng dạng: <Chữ gốc nguyên bản> ||| <Bản dịch tiếng Việt> (ngăn cách bằng dấu |||).\n`
    : '';

  // Prefer 35s silence-cut geminiChunks (zero timestamp drift!), fallback to wavChunks -> single wavBlob
  const audioChunks = (Array.isArray(geminiChunks) && geminiChunks.length > 0)
    ? geminiChunks
    : ((Array.isArray(wavChunks) && wavChunks.length > 1)
      ? wavChunks
      : (wavBlob ? [{ startSec: 0, endSec: durationSec || 0, blob: wavBlob, speechIntervals: speechIntervals || [] }] : []));

  const pinnedState = { geminiModel: null, resolvedGeminiModels: null };
  const allCues = [];

  if (audioChunks.length > 1 && !preferVision) {
    // Process in tight ~35s silence-cut windows so Gemini keeps sharp 1-to-1 sentence alignment & zero drift!
    const fmtMinSec = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    for (let ci = 0; ci < audioChunks.length; ci++) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      const ch = audioChunks[ci];
      const chDur = Math.max(1, (Number(ch.endSec) || durationSec) - (Number(ch.startSec) || 0));
      const pct = 20 + Math.round((ci / audioChunks.length) * 28);
      onProgress?.(pct, `🤖 Gemini AI đang nghe & dịch khớp từng câu đoạn ${ci + 1}/${audioChunks.length} (${fmtMinSec(ch.startSec)}–${fmtMinSec(ch.endSec)})...`);

      const audioB64 = await blobToBase64(ch.blob);
      const anchorLines = allCues.length > 6 ? allCues.slice(0, 3).map((c) => c.text).filter(Boolean) : [];
      const prevTail = allCues.slice(-6).map((c) => c.text).filter(Boolean);
      const contParts = [];
      if (anchorLines.length) contParts.push(`MẪU VĂN PHONG ĐẦU VIDEO:\n- ${anchorLines.join('\n- ')}`);
      if (prevTail.length) contParts.push(`6 CÂU VỪA DỊCH NGAY TRƯỚC ĐÓ (giữ đồng nhất nhân vật & xưng hô, KHÔNG dịch lại):\n- ${prevTail.join('\n- ')}`);
      const contInst = contParts.length ? `${contParts.join('\n')}\n` : '';
      const vadGuide = formatSpeechGuide(ch.speechIntervals);

      const parts = [
        { inlineData: { mimeType: 'audio/wav', data: audioB64 } },
        {
          text:
            `Hãy nghe kỹ TỪNG CÂU trong đoạn âm thanh dài ${chDur.toFixed(1)} giây này (đoạn ${ci + 1}/${audioChunks.length}), sau đó xuất phụ đề SRT tiếng Việt KHỚP TỪNG CÂU 1-1.\n` +
            langInst +
            `PHONG CÁCH DỊCH: ${styleInst}\n` +
            seriesInst +
            glossInst +
            multiInst +
            biInst +
            sfxInst +
            viralInst +
            contInst +
            vadGuide +
            `QUY TẮC BẮT BUỘC:\n` +
            `1. BẮT BUỘC dùng đúng định dạng SRT chuẩn HH:MM:SS,mmm --> HH:MM:SS,mmm (ví dụ 00:00:01,200 --> 00:00:03,800), bắt đầu từ 00:00:00,000 đến tối đa ${chDur.toFixed(1)} giây.\n` +
            `2. DỊCH KHỚP TỪNG CÂU 1-1: Mỗi câu/mệnh đề người nói phát ra = ĐÚNG 1 block SRT ngắn (khoảng 1.2s–4.5s). TUYỆT ĐỐI KHÔNG tóm tắt, KHÔNG gộp nhiều câu thành 1 dòng, KHÔNG bỏ sót câu nào, KHÔNG bịa lời vào đoạn im lặng!\n` +
            `3. Cân số chữ tiếng Việt vừa khít số giây thực tế (~3.5–4.5 chữ/giây), 100% văn nói tự nhiên gãy gọn, đặt dấu , ? ! đúng nhịp lấy hơi cho lồng tiếng AI.\n` +
            `4. Đồng bộ nhất quán mốc năm, số liệu, giá tiền xuyên suốt toàn video (không tự nhảy năm 2025->2024); ưu tiên khẩu ngữ tự nhiên (ăn uống, cụng ly/cạn ly...), KHÔNG tự bịa tên món ăn/đồ vật khi âm thanh mờ, bỏ qua tiếng ồn/tiếng hô vô nghĩa.\n` +
            `5. Thẻ {{...}} phải mở đóng đủ cặp trên cùng dòng (không tạo thẻ cụt hay lồng nhau); thẻ [SFX:<id>] chỉ dùng ID hợp lệ trong danh sách hỗ trợ (tối đa 1–2 SFX mỗi 15–20 giây), không bịa ID mới.\n` +
            `6. CHỈ xuất nội dung SRT, KHÔNG giải thích hay thêm bất kỳ chữ thừa nào.`,
        },
      ];
      const rawResp = await callGeminiJsonOrText(geminiKeys, [{ parts }], signal, pinnedState);
      const parsed = parseSrt(rawResp);
      const aligned = alignGeminiChunkCues(parsed, ch.speechIntervals, Number(ch.startSec) || 0, chDur, durationSec, multiSpeaker, viralHighlight);
      allCues.push(...aligned);
    }
  } else {
    const parts = [];
    if (preferVision && videoEl && durationSec > 0) {
      onProgress?.(22, '🎯 Đang chụp khung hình để Gemini đọc chữ gốc...');
      const frames = await sampleVisionFrames(videoEl, durationSec, 8, signal);
      for (const f of frames) {
        parts.push({ text: `[Khung hình tại ${f.time}s]` });
        parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.b64 } });
      }
    }

    const singleBlob = audioChunks[0]?.blob || wavBlob;
    const singleSpeech = audioChunks[0]?.speechIntervals || speechIntervals || [];
    if (singleBlob) {
      onProgress?.(26, '🤖 Đang chuẩn bị âm thanh gửi Gemini AI...');
      const audioB64 = await blobToBase64(singleBlob);
      parts.push({
        inlineData: { mimeType: 'audio/wav', data: audioB64 },
      });
    } else if (!parts.length) {
      throw new Error('Video không có âm thanh. Hãy bật "Đọc thêm chữ trên hình (Gemini Vision)"!');
    }

    const vadGuide = singleBlob ? formatSpeechGuide(singleSpeech) : '';
    parts.push({
      text:
        `Hãy ${singleBlob ? 'nghe kỹ TỪNG CÂU trong toàn bộ âm thanh (và đọc chữ trên khung hình nếu có)' : 'đọc toàn bộ chữ phụ đề trên các khung hình'} của video dài ${durationSec.toFixed(1)} giây này, sau đó xuất phụ đề SRT tiếng Việt KHỚP TỪNG CÂU 1-1.\n` +
        langInst +
        `PHONG CÁCH DỊCH: ${styleInst}\n` +
        seriesInst +
        glossInst +
        multiInst +
        biInst +
        sfxInst +
        viralInst +
        vadGuide +
        `QUY TẮC BẮT BUỘC:\n` +
        `1. BẮT BUỘC dùng đúng định dạng SRT chuẩn HH:MM:SS,mmm --> HH:MM:SS,mmm (ví dụ 00:00:00,400 --> 00:00:03,100), không vượt quá ${durationSec.toFixed(1)} giây.\n` +
        `2. DỊCH KHỚP TỪNG CÂU 1-1: Mỗi câu/mệnh đề thực tế = ĐÚNG 1 block SRT ngắn (1.2s–4.5s). TUYỆT ĐỐI KHÔNG tóm tắt, KHÔNG gộp 2–3 câu thành 1 dòng, KHÔNG bỏ sót câu nào, KHÔNG bịa lời vào đoạn im lặng!\n` +
        `3. Cân số chữ tiếng Việt vừa khít số giây thực tế (~3.5–4.5 chữ/giây), diễn đạt 100% văn nói tự nhiên gãy gọn, đặt dấu , ? ! đúng nhịp lấy hơi cho lồng tiếng AI (CẤM dịch cứng kiểu Google Dịch).\n` +
        `4. Đồng bộ nhất quán mốc năm, số liệu, giá tiền xuyên suốt toàn video (không tự nhảy năm 2025->2024); ưu tiên khẩu ngữ tự nhiên (ăn uống, cụng ly/cạn ly...), KHÔNG tự bịa tên món ăn/đồ vật khi âm thanh mờ, bỏ qua tiếng ồn/tiếng hô vô nghĩa.\n` +
        `5. Thẻ {{...}} phải mở đóng đủ cặp trên cùng dòng (không tạo thẻ cụt hay lồng nhau); thẻ [SFX:<id>] chỉ dùng ID hợp lệ trong danh sách hỗ trợ (tối đa 1–2 SFX mỗi 15–20 giây), không bịa ID mới.\n` +
        `6. CHỈ xuất nội dung SRT, KHÔNG giải thích hay thêm bất kỳ chữ thừa nào.`,
    });

    onProgress?.(32, '🤖 Gemini AI đang nghe hiểu & dịch khớp từng câu...');
    const rawResp = await callGeminiJsonOrText(geminiKeys, [{ parts }], signal, pinnedState);
    const parsed = parseSrt(rawResp);
    const aligned = alignGeminiChunkCues(parsed, singleSpeech, 0, durationSec, durationSec, multiSpeaker, viralHighlight);
    allCues.push(...aligned);
  }

  if (!allCues.length) {
    throw new Error('Gemini không trả về phụ đề SRT hợp lệ. Thử bấm lại hoặc thêm Groq Key miễn phí!');
  }

  // Auto-repair any untranslated CJK/foreign lines leaked by Gemini Direct Audio
  const gemBadIdxs = [];
  for (let i = 0; i < allCues.length; i++) {
    if (needsLineRepair(allCues[i].text, allCues[i].orig)) gemBadIdxs.push(i);
  }
  if (gemBadIdxs.length > 0 && gemBadIdxs.length <= 40) {
    try {
      const repPrompt =
        `Các dòng sau còn sót chữ nước ngoài (Trung/Nhật/Hàn/Anh). Hãy dịch lại 100% tiếng Việt tự nhiên, gãy gọn${multiSpeaker ? ' (giữ nguyên thẻ [M] hoặc [F] đầu dòng)' : ''}, đúng số thứ tự [1]..[${gemBadIdxs.length}]:\n` +
        gemBadIdxs.map((bi, ri) => `[${ri + 1}] ${allCues[bi].text}`).join('\n');
      const repResp = await callGeminiJsonOrText(geminiKeys, [{ parts: [{ text: repPrompt }] }], signal, pinnedState);
      const repLines = parseNumberedLines(repResp, gemBadIdxs.length, 1);
      for (let ri = 0; ri < gemBadIdxs.length; ri++) {
        const cleanedRep = cleanTranslatedCueText(repLines[ri], multiSpeaker, viralHighlight);
        if (cleanedRep && !needsLineRepair(cleanedRep, allCues[gemBadIdxs[ri]].orig)) {
          allCues[gemBadIdxs[ri]].text = cleanedRep;
        }
      }
    } catch {}
  }

  let finalCues = applyGlossaryToCues(allCues, glossary);
  if (multiSpeaker) finalCues = stabilizeMultiSpeakerTags(finalCues);
  onProgress?.(50, `✅ Gemini đã dịch xong ${finalCues.length} câu phụ đề!`);
  return {
    cues: finalCues,
    srt: formatSrt(finalCues),
    engine: 'gemini',
  };
}

export async function callAiJsonText({ prompt, geminiApiKey, groqApiKey, signal }) {
  const gKeys = parseApiKeys(geminiApiKey, 'gemini');
  const qKeys = parseApiKeys(groqApiKey, 'groq');
  if (gKeys.length) {
    try {
      const r = await callGeminiJsonOrText(gKeys, [{ parts: [{ text: prompt }] }], signal);
      if (r) return r;
    } catch {}
  }
  if (qKeys.length) {
    return await callGroqChat(qKeys, 'Chỉ xuất JSON hợp lệ tiếng Việt có đầy đủ dấu UTF-8.', prompt, signal);
  }
  return '';
}

export async function generateViralMeta({ srtContent, styles, geminiApiKey, groqApiKey, signal }) {
  const cues = parseSrt(srtContent || '');
  const scriptText = cues.map((c) => c.text).join(' ').slice(0, 3000).trim() || String(srtContent || '').trim();
  if (!scriptText) throw new Error('Chưa có phụ đề tiếng Việt để tạo Tiêu đề & Hashtag.');
  const prompt =
    `Bạn là chuyên gia content TikTok / YouTube Shorts / Reels tại Việt Nam.\n` +
    `Dựa vào nội dung video sau, trả về JSON hợp lệ tiếng Việt có đầy đủ dấu UTF-8:\n` +
    `- titles: Đúng 3 tiêu đề móc câu (6-14 từ, gây tò mò 3 giây đầu).\n` +
    `- description: 1 đoạn mô tả ngắn (2-3 câu + kêu gọi follow/bình luận).\n` +
    `- hashtags: 6-8 hashtag phù hợp bắt đầu bằng #.\n` +
    `Phong cách: ${(Array.isArray(styles) ? styles.join(',') : styles) || 'modern'}.\n\n` +
    `NỘI DUNG:\n${scriptText}\n\n` +
    `CHỈ TRẢ VỀ JSON:\n{"titles":["...","...","..."],"description":"...","hashtags":["#...","#..."]}`;

  const gKeys = parseApiKeys(geminiApiKey, 'gemini');
  const qKeys = parseApiKeys(groqApiKey, 'groq');
  let raw = '';
  if (gKeys.length) {
    try {
      raw = await callGeminiJsonOrText(gKeys, [{ parts: [{ text: prompt }] }], signal);
    } catch {}
  }
  if (!raw && qKeys.length) {
    raw = await callGroqChat(qKeys, 'Chỉ xuất JSON hợp lệ tiếng Việt có đầy đủ dấu UTF-8.', prompt, signal);
  }
  if (!raw) throw new Error('Chưa nhập Groq Key hoặc Gemini Key để tạo Tiêu đề Viral!');
  const cleaned = raw.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  const obj = JSON.parse(s >= 0 && e > s ? cleaned.slice(s, e + 1) : cleaned);
  return {
    titles: Array.isArray(obj.titles) ? obj.titles : [],
    description: String(obj.description || ''),
    hashtags: Array.isArray(obj.hashtags) ? obj.hashtags : [],
  };
}
