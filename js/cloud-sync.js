/**
 * Van Linh AuTo v8.0.0 — Cloud Sync Presets + Series Memory Engine (Pillar 3)
 * Cross-platform Supabase sync (Android <-> iPhone <-> PC Studio Pro)
 * + Zero-server-cost AI Series Memory auto-extractor (glossary, pronouns, rolling episode summary).
 */

import { API_BASE } from './api-config.js?v=805';
import { extractSpeakerTag } from './srt.js?v=805';
import { stripSfxTags } from './sfx-engine.js?v=805';
import { stripHighlightMarkers } from './viral-subtitles.js?v=805';

function getAuthCreds() {
  const token = (typeof localStorage !== 'undefined' && localStorage.getItem('vl_ios_auth_token')) || '';
  const deviceHash = (typeof localStorage !== 'undefined' && localStorage.getItem('vl_ios_device_hash')) || '';
  return { token, deviceHash };
}

async function callCloudAction(action, payload = {}) {
  const { token, deviceHash } = getAuthCreds();
  if (!token || !deviceHash) {
    return { ok: false, unauthenticated: true, error: 'Vui lòng đăng nhập để dùng đồng bộ đám mây!' };
  }
  const r = await fetch(`${API_BASE}/auth/${action}`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, deviceHash, ...payload }),
  });
  const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  return data || { ok: false, error: 'Lỗi kết nối Cloud.' };
}

// ===== 1. CLOUD PRESETS =====
export async function fetchCloudPresets() {
  return await callCloudAction('presets-list');
}

export async function saveCloudPreset(name, config) {
  return await callCloudAction('preset-save', { name, config });
}

export async function deleteCloudPreset(name) {
  return await callCloudAction('preset-delete', { name });
}

// ===== 2. SERIES MEMORY (TRÍ NHỚ BỘ PHIM) =====
const LOCAL_SERIES_KEY = 'vl_series_memory_local_v8';

export function loadLocalSeriesList() {
  try {
    const arr = JSON.parse(localStorage.getItem(LOCAL_SERIES_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveLocalSeriesList(list) {
  try {
    localStorage.setItem(LOCAL_SERIES_KEY, JSON.stringify((list || []).slice(0, 50)));
  } catch {}
}

export async function fetchSeriesMemoryList() {
  const res = await callCloudAction('series-list');
  if (res?.ok && Array.isArray(res.series)) {
    saveLocalSeriesList(res.series);
    return { ok: true, series: res.series, cloud: true };
  }
  return { ok: false, series: loadLocalSeriesList(), cloud: false, error: res?.error || '' };
}

export async function saveSeriesMemoryItem({ seriesName, glossary = '', pronouns = '', summary = '', episodeCount = 1 }) {
  const cleanName = String(seriesName || '').trim().slice(0, 80);
  if (!cleanName) return { ok: false, error: 'Tên bộ phim không được để trống!' };

  // Save locally immediately so offline/unauthenticated users never lose work
  const local = loadLocalSeriesList().filter((x) => x.seriesName !== cleanName);
  const item = {
    seriesName: cleanName,
    glossary: String(glossary || '').slice(0, 8000),
    pronouns: String(pronouns || '').slice(0, 4000),
    summary: String(summary || '').slice(0, 4000),
    episodeCount: Math.max(1, Number(episodeCount) || 1),
    updatedAt: new Date().toISOString(),
  };
  local.unshift(item);
  saveLocalSeriesList(local);

  const res = await callCloudAction('series-save', item);
  if (res?.ok && Array.isArray(res.series)) {
    saveLocalSeriesList(res.series);
    return { ok: true, item: res.item || item, series: res.series, cloud: true };
  }
  return { ok: true, item, series: local, cloud: false, error: res?.error || '' };
}

export async function deleteSeriesMemoryItem(seriesName) {
  const cleanName = String(seriesName || '').trim();
  const local = loadLocalSeriesList().filter((x) => x.seriesName !== cleanName);
  saveLocalSeriesList(local);

  const res = await callCloudAction('series-delete', { seriesName: cleanName });
  if (res?.ok && Array.isArray(res.series)) {
    saveLocalSeriesList(res.series);
    return { ok: true, series: res.series, cloud: true };
  }
  return { ok: true, series: local, cloud: false };
}

/**
 * Build Series Memory prompt section injected into ai-engine.js before translating an episode.
 */
export function buildSeriesMemoryInstruction(seriesMem) {
  if (!seriesMem || !seriesMem.seriesName) return '';
  const parts = [`TRÍ NHỚ BỘ PHIM "${seriesMem.seriesName}" (Đang dịch Tập ${(Number(seriesMem.episodeCount) || 0) + 1} — BẮT BUỘC đồng nhất tuyệt đối với các tập trước):`];
  if (String(seriesMem.glossary || '').trim()) {
    parts.push(`- Tên nhân vật & Thuật ngữ cố định:\n${String(seriesMem.glossary).trim()}`);
  }
  if (String(seriesMem.pronouns || '').trim()) {
    parts.push(`- Quy tắc xưng hô giữa các nhân vật:\n${String(seriesMem.pronouns).trim()}`);
  }
  if (String(seriesMem.summary || '').trim()) {
    parts.push(`- Tóm tắt diễn biến tập trước:\n${String(seriesMem.summary).trim()}`);
  }
  return parts.length > 1 ? `\n${parts.join('\n')}\n` : '';
}

/**
 * Merge two newline-separated glossary/pronoun blocks without duplicating existing entries.
 */
function mergeBulletLines(existingText, addedText, maxLines = 60) {
  const seen = new Set();
  const out = [];
  for (const src of [existingText, addedText]) {
    for (const raw of String(src || '').split(/\r?\n/)) {
      const line = raw.replace(/^[-•*]\s*/, '').trim();
      if (!line) continue;
      const key = line.split(/=>|->|=|:/)[0].trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(line);
      if (out.length >= maxLines) break;
    }
  }
  return out.join('\n');
}

/**
 * Fast 1-shot AI post-pass to extract new character names, pronouns, and rolling 2-sentence summary
 * using the user's own Gemini/Groq key (0đ server cost!).
 */
export async function extractSeriesMemoryUpdate({ cues, existingMemory, geminiApiKey, groqApiKey, callAiJsonText, signal }) {
  if (!existingMemory?.seriesName || !Array.isArray(cues) || !cues.length || typeof callAiJsonText !== 'function') {
    return null;
  }
  const sampleLines = cues
    .slice(0, 90)
    .map((c) => {
      const vi = stripHighlightMarkers(stripSfxTags(extractSpeakerTag(c.text || '').text));
      const orig = String(c.orig || '').trim();
      return orig ? `${orig} => ${vi}` : vi;
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 4200);

  if (!sampleLines) return null;

  const epNext = (Number(existingMemory.episodeCount) || 0) + 1;
  const prompt =
    `Bạn là trợ lý quản lý kịch bản phim dài tập.\n` +
    `Bộ phim: "${existingMemory.seriesName}" (vừa dịch xong tập ${epNext}).\n` +
    `Dữ liệu cũ đã nhớ:\n` +
    `- Glossary cũ: ${existingMemory.glossary || '(trống)'}\n` +
    `- Xưng hô cũ: ${existingMemory.pronouns || '(trống)'}\n` +
    `- Tóm tắt cũ: ${existingMemory.summary || '(trống)'}\n\n` +
    `LỜI THOẠI TẬP VỪA DỊCH:\n${sampleLines}\n\n` +
    `Hãy trích xuất ngắn gọn để giữ đồng nhất cho tập sau và TRẢ VỀ DUY NHẤT JSON hợp lệ:\n` +
    `{\n` +
    `  "newGlossary": "Mỗi dòng 1 cặp: Tên gốc => Tên Việt (chỉ thêm nhân vật/thuật ngữ mới xuất hiện)",\n` +
    `  "newPronouns": "Mỗi dòng 1 quy tắc xưng hô rõ ràng (VD: Lâm Phong gọi Tô Nhiễm: em/nàng)",\n` +
    `  "updatedSummary": "Tóm tắt liền mạch tối đa 3 câu ngắn bao gồm diễn biến mới nhất của tập này"\n` +
    `}`;

  try {
    const raw = await callAiJsonText({ prompt, geminiApiKey, groqApiKey, signal });
    if (!raw) return null;
    const cleaned = raw.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    const obj = JSON.parse(s >= 0 && e > s ? cleaned.slice(s, e + 1) : cleaned);
    return {
      seriesName: existingMemory.seriesName,
      glossary: mergeBulletLines(existingMemory.glossary, obj.newGlossary || '', 60),
      pronouns: mergeBulletLines(existingMemory.pronouns, obj.newPronouns || '', 30),
      summary: String(obj.updatedSummary || existingMemory.summary || '').trim().slice(0, 1200),
      episodeCount: epNext,
    };
  } catch {
    return null;
  }
}
