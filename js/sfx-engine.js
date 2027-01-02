/**
 * Van Linh AuTo v8.0.5 — Smart Auto-SFX Engine (Pillar 2)
 * 16 ultra-light bundled studio SFX (147 KB total) + AI [SFX:<id>] tag parser
 * + Vietnamese dramatic/funny/transition cue auto-detector + OfflineAudioContext mixer.
 */

export const SFX_CATALOG = [
  { id: 'boom',      label: 'Vine Boom',    emoji: '💥', gain: 0.78, file: 'sfx/boom.m4a',      hint: 'cú sốc, bất ngờ, toang rồi, plot twist' },
  { id: 'whoosh',    label: 'Whoosh',       emoji: '💨', gain: 0.65, file: 'sfx/whoosh.m4a',    hint: 'chuyển cảnh, lướt nhanh, ngay sau đó' },
  { id: 'pop',       label: 'Pop',          emoji: '🫧', gain: 0.70, file: 'sfx/pop.m4a',       hint: 'xuất hiện, nhấn mạnh nhẹ, điểm hay' },
  { id: 'ding',      label: 'Ding Ý Tưởng', emoji: '🔔', gain: 0.68, file: 'sfx/ding.m4a',      hint: 'chính xác, phát hiện bí mật, nảy ra ý tưởng' },
  { id: 'impact',    label: 'Impact Hit',   emoji: '⚡', gain: 0.76, file: 'sfx/impact.m4a',    hint: 'cao trào kịch tính, bùng nổ, tuyên bố mạnh' },
  { id: 'heartbeat', label: 'Nhịp Tim',     emoji: '💓', gain: 0.72, file: 'sfx/heartbeat.m4a', hint: 'hồi hộp, căng thẳng, lo lắng, bí ẩn' },
  { id: 'fail',      label: 'Fail Kèn Xịt', emoji: '🎺', gain: 0.62, file: 'sfx/fail.m4a',      hint: 'thất bại, xui xẻo, mất trắng, gãy gánh' },
  { id: 'crow',      label: 'Quạ Kêu',      emoji: '🐦‍⬛', gain: 0.62, file: 'sfx/crow.m4a',      hint: 'quê độ, cạn lời, im phăng phắc, ngơ ngác' },
  { id: 'laugh',     label: 'Cười Hài',     emoji: '😂', gain: 0.60, file: 'sfx/laugh.m4a',     hint: 'hài hước, buồn cười, trêu chọc, tấu hài' },
  { id: 'boing',     label: 'Lò Xo Boing',  emoji: '🌀', gain: 0.64, file: 'sfx/boing.m4a',     hint: 'ngã ngửa, trượt chân, lố bịch, tấu hài' },
  { id: 'ching',     label: 'Tiền Ka-Ching',emoji: '💰', gain: 0.66, file: 'sfx/ching.m4a',     hint: 'kiếm tiền, giàu to, triệu đô, trúng lớn, chốt đơn' },
  { id: 'punch',     label: 'Đấm / Tát',    emoji: '👊', gain: 0.75, file: 'sfx/punch.m4a',     hint: 'tát, đấm, đánh, phản đòn, vả mặt' },
  { id: 'glitch',    label: 'Glitch Zap',   emoji: '📺', gain: 0.60, file: 'sfx/glitch.m4a',    hint: 'bẻ lái gắt, đảo ngược, lỗi hệ thống, ảo ma' },
  { id: 'riser',     label: 'Riser Căng',   emoji: '📈', gain: 0.62, file: 'sfx/riser.m4a',     hint: 'sắp xảy ra chuyện lớn, chuẩn bị, đếm ngược' },
  { id: 'sparkle',   label: 'Lấp Lánh',     emoji: '✨', gain: 0.64, file: 'sfx/sparkle.m4a',   hint: 'lột xác, đẹp xuất sắc, thắng lớn, phép màu' },
  { id: 'shutter',   label: 'Chụp Ảnh',     emoji: '📸', gain: 0.68, file: 'sfx/shutter.m4a',   hint: 'bắt quả tang, bằng chứng, đứng hình' },
];

export const SFX_MAP = Object.fromEntries(SFX_CATALOG.map((s) => [s.id, s]));

// Closed [SFX:boom] / [SFX:sai_id] / [SFX:tiếng nổ] (never crosses another '[')
const SFX_CLOSED_RE = /\[\s*SFX\s*[:：]?\s*([^\]\[\r\n]{0,28})\]/gi;
// Unclosed "[SFX:boom" (missing closing bracket) — stops before spaces/sentence text
const SFX_OPEN_RE = /\[\s*SFX\s*[:：]?\s*([a-z0-9_-]*)/gi;
// Bare "SFX:boom]" (missing opening bracket)
const SFX_BARE_RE = /(?<![\p{L}\p{N}])SFX\s*[:：]\s*([a-z0-9_-]+)\]?/giu;

export function extractSfxTags(raw) {
  const s = String(raw || '');
  const sfxIds = [];
  const collect = (idRaw) => {
    const low = String(idRaw || '').trim().split(/[\s.]+/)[0].toLowerCase();
    if (low && SFX_MAP[low] && !sfxIds.includes(low)) sfxIds.push(low);
  };
  let cleaned = s.replace(SFX_CLOSED_RE, (_, inner) => { collect(inner); return ' '; });
  cleaned = cleaned.replace(SFX_OPEN_RE, (_, inner) => { collect(inner); return ' '; });
  cleaned = cleaned.replace(SFX_BARE_RE, (_, inner) => { collect(inner); return ' '; });
  cleaned = cleaned.replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n+ */g, '\n').trim();
  return { sfxIds, cleanText: cleaned };
}

export function stripSfxTags(raw, { keepNewlines = false } = {}) {
  const t = String(raw || '')
    .replace(SFX_CLOSED_RE, ' ')
    .replace(SFX_OPEN_RE, ' ')
    .replace(SFX_BARE_RE, ' ');
  if (keepNewlines) {
    return t.replace(/\r/g, '').replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n+ */g, '\n').trim();
  }
  return t.replace(/\s+/g, ' ').trim();
}

export function buildSfxPromptInstruction(enabled) {
  if (!enabled) return '';
  const ids = SFX_CATALOG.map((s) => `${s.id} (${s.hint})`).join('; ');
  return (
    `CHẾ ĐỘ AUTO-SFX THÔNG MINH (MẬT ĐỘ HỢP LÝ — TỐI ĐA 1–2 THẺ MỖI 15–20 GIÂY, KHÔNG LẠM DỤNG):\n` +
    `- CHỈ chèn thẻ [SFX:<id>] đầy đủ ngoặc vuông đóng mở vào ĐẦU câu thực sự cao trào/hài/chuyển cảnh (đặt sau thẻ [M]/[F] nếu có), KHÔNG chèn ở câu bình thường.\n` +
    `- CHỈ được dùng <id> có trong danh sách hỗ trợ sau, TUYỆT ĐỐI KHÔNG tự bịa ID mới: ${ids}.\n`
  );
}

// v8.0.5: Unicode-aware word boundaries (ASCII \b failed on Vietnamese accented edge letters!)
function makeVnRegex(wordsPipe) {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${wordsPipe.replace(/ /g, '\\s+')})(?![\\p{L}\\p{N}])`, 'iu');
}

const HEURISTIC_RULES = [
  { id: 'boom',      re: makeVnRegex('sốc|bất ngờ|toang rồi|không thể tin|chấn động|kinh hoàng|ngỡ ngàng|vỡ lẽ|lộ diện|thật không ngờ') },
  { id: 'punch',     re: makeVnRegex('tát thẳng|vả mặt|đấm thẳng|tung cú đấm|đá bay|đập tan|hạ gục|ra tay') },
  { id: 'ching',     re: makeVnRegex('tỷ phú|triệu đô|tỷ đồng|giàu to|trúng số|kiếm bộn|chốt đơn|tiền tỷ|lãi khủng|bán chạy') },
  { id: 'crow',      re: makeVnRegex('quê độ|cạn lời|im phăng phắc|ngơ ngác|đứng hình|quê xệ|không biết nói gì') },
  { id: 'fail',      re: makeVnRegex('thất bại|trắng tay|phá sản|xui xẻo|gãy gánh|mất sạch|thảm hại|hết cứu') },
  { id: 'laugh',     re: makeVnRegex('cười xỉu|hài vãi|tấu hài|buồn cười|cười bò|bó tay luôn|chịu luôn') },
  { id: 'glitch',    re: makeVnRegex('bẻ lái|ảo ma|ảo thật đấy|đảo ngược|lật kèo|plot twist|ai ngờ đâu') },
  { id: 'heartbeat', re: makeVnRegex('tim đập|hồi hộp|nín thở|căng thẳng|nguy hiểm|rùng mình|lạnh sống lưng') },
  { id: 'ding',      re: makeVnRegex('bí mật|sự thật là|chính xác|phát hiện ra|mẹo cực hay|nảy ra ý tưởng|hóa ra là') },
  { id: 'sparkle',   re: makeVnRegex('lột xác|đẹp xuất sắc|đỉnh của chóp|siêu phẩm|tuyệt đẹp|chiến thắng|thăng cấp') },
  { id: 'shutter',   re: makeVnRegex('bắt quả tang|bằng chứng|chụp lại|ghi hình|camera quay lại') },
  { id: 'whoosh',    re: makeVnRegex('ngay sau đó|chuyển cảnh|vài năm sau|hôm sau|tối hôm đó|quay trở lại|tiếp theo') },
];

/**
 * Plan exact SFX trigger events [{ timeSec, id, gain }] from translated cues.
 * Respects AI [SFX:id] tags first, then fills impactful cues via smart Vietnamese heuristics
 * while enforcing strict density guard (at most 2 SFX per 18s window, ~1-2 per 15-20s).
 */
export function planSfxEventsFromCues(cues, { enabled = false, minGapSec = 7.5, maxPerMin = 6 } = {}) {
  if (!enabled || !Array.isArray(cues) || !cues.length) return [];
  const events = [];
  let lastEventTime = -99;
  const maxDurMin = Math.max(0.5, ((cues[cues.length - 1]?.end || 30) / 60));
  const maxTotal = Math.max(3, Math.round(maxDurMin * maxPerMin));
  const windowFull = (t) => events.filter((ev) => Math.abs(ev.timeSec - t) < 18.0).length >= 2;

  // Pass 1: Explicit AI-tagged SFX (stored in cue.sfx or inline [SFX:id]; unknown ids discarded)
  const usedCueIdx = new Set();
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (!c) continue;
    let sfxId = c.sfx && SFX_MAP[c.sfx] ? c.sfx : '';
    if (!sfxId) {
      const { sfxIds } = extractSfxTags(c.text);
      if (sfxIds.length) sfxId = sfxIds[0];
    }
    if (!sfxId) continue;
    const t = Math.max(0.05, (Number(c.start) || 0) - 0.04);
    if (t - lastEventTime < 6.0 || windowFull(t)) continue;
    events.push({ timeSec: t, id: sfxId, gain: SFX_MAP[sfxId].gain, cueIdx: i, source: 'ai' });
    usedCueIdx.add(i);
    lastEventTime = t;
    if (events.length >= maxTotal) break;
  }

  // Pass 2: Smart Vietnamese keyword heuristic when AI emitted sparse tags (or user reused SRT)
  if (events.length < Math.min(maxTotal, Math.max(2, Math.floor(cues.length / 6)))) {
    for (let i = 0; i < cues.length && events.length < maxTotal; i++) {
      if (usedCueIdx.has(i)) continue;
      const c = cues[i];
      const txt = stripSfxTags(c?.text || '');
      if (!txt) continue;
      const t = Math.max(0.08, (Number(c.start) || 0) - 0.04);
      const tooClose = events.some((ev) => Math.abs(ev.timeSec - t) < minGapSec);
      if (tooClose || windowFull(t)) continue;
      for (const rule of HEURISTIC_RULES) {
        if (rule.re.test(txt)) {
          events.push({ timeSec: t, id: rule.id, gain: SFX_MAP[rule.id].gain * 0.92, cueIdx: i, source: 'auto' });
          break;
        }
      }
    }
  }

  events.sort((a, b) => a.timeSec - b.timeSec);
  return events;
}

const sfxRawArrayBufCache = new Map(); // id -> ArrayBuffer

function resolveSfxAssetUrl(relFile) {
  const path = String(window.location?.pathname || '');
  const prefix = /\/pc(?:\/|$)/.test(path) ? '../' : './';
  return `${prefix}${relFile}?v=805`;
}

async function fetchSfxArrayBuffer(id) {
  const spec = SFX_MAP[id];
  if (!spec) return null;
  if (sfxRawArrayBufCache.has(id)) return sfxRawArrayBufCache.get(id).slice(0);
  const r = await fetch(resolveSfxAssetUrl(spec.file), { cache: 'force-cache' });
  if (!r.ok) return null;
  const ab = await r.arrayBuffer();
  sfxRawArrayBufCache.set(id, ab);
  return ab.slice(0);
}

function decodeAudioSafe(ctx, ab) {
  return new Promise((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(ab, resolve, reject);
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Decode unique SFX buffers needed for a given event list (safe & lightweight).
 */
export async function loadSfxBuffersForEvents(events, audioCtx = null) {
  const needed = [...new Set((events || []).map((e) => e?.id).filter((id) => SFX_MAP[id]))];
  const map = new Map();
  if (!needed.length) return map;
  const AC = window.AudioContext || window.webkitAudioContext;
  const owns = !audioCtx || audioCtx.state === 'closed';
  const ctx = owns ? new AC() : audioCtx;
  try {
    for (const id of needed) {
      try {
        const ab = await fetchSfxArrayBuffer(id);
        if (!ab) continue;
        const buf = await decodeAudioSafe(ctx, ab);
        if (buf && buf.duration > 0.02) map.set(id, buf);
      } catch {}
    }
  } finally {
    if (owns) {
      try { await ctx.close(); } catch {}
    }
  }
  return map;
}

/**
 * Schedule decoded SFX events into an OfflineAudioContext (supports both full render & segmented render).
 * Automatically ducks SFX slightly (~0.74x) if firing directly over active TTS speech so voice stays crystal clear.
 */
export function scheduleSfxEventsInOffline(offline, destNode, sfxEvents, sfxBuffers, segStartSec, segDur, sfxVol = 0.65, speechWindows = []) {
  if (!sfxEvents?.length || !sfxBuffers?.size || sfxVol <= 0.01) return 0;
  let scheduled = 0;
  for (const ev of sfxEvents) {
    const localStart = (Number(ev.timeSec) || 0) - segStartSec;
    if (localStart < -0.15 || localStart >= segDur - 0.05) continue;
    const buf = sfxBuffers.get(ev.id);
    if (!buf) continue;
    const startAt = Math.max(0, localStart);
    const overSpeech = speechWindows.some(([s, e]) => startAt >= s - 0.05 && startAt <= e);
    const finalGain = Math.min(1.15, (Number(ev.gain) || 0.7) * sfxVol * (overSpeech ? 0.74 : 1.0));
    if (finalGain <= 0.01) continue;

    const src = offline.createBufferSource();
    src.buffer = buf;
    const g = offline.createGain();
    g.gain.setValueAtTime(finalGain, startAt);
    const playDur = Math.min(buf.duration, Math.max(0.05, segDur - startAt));
    if (playDur < buf.duration - 0.02 && playDur > 0.06) {
      g.gain.setValueAtTime(finalGain, Math.max(startAt, startAt + playDur - 0.04));
      g.gain.linearRampToValueAtTime(0, startAt + playDur);
    }
    src.connect(g);
    g.connect(destNode);
    src.start(startAt, 0, playDur);
    scheduled++;
  }
  return scheduled;
}

/**
 * Play a single SFX immediately in the browser for UI auditioning.
 */
export async function previewSfxClip(id, vol = 0.75) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !SFX_MAP[id]) return;
  const ctx = new AC();
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    const ab = await fetchSfxArrayBuffer(id);
    if (!ab) return;
    const buf = await decodeAudioSafe(ctx, ab);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = Math.max(0.1, Math.min(1.0, vol * (SFX_MAP[id].gain || 0.75)));
    src.connect(g);
    g.connect(ctx.destination);
    src.onended = () => { try { ctx.close(); } catch {} };
    src.start(0);
  } catch {
    try { await ctx.close(); } catch {}
  }
}
