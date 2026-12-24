/**
 * Client-Side AI Translation Engine (0đ Server Cost):
 *  - Mode 1: Groq Whisper-large-v3-turbo + Groq LLM / Gemini Flash Hybrid (ultra-fast 3-8s!)
 *  - Mode 2: Gemini Direct Multimodal Audio (+ optional Video Frames Vision mode)
 */

import { formatSrt, parseSrt } from './srt.js';

const STYLE_PROMPTS = {
  modern: 'Dịch tiếng Việt hiện đại, tự nhiên, trôi chảy, đúng ngữ cảnh đời thường, không cứng nhắc kiểu dịch máy.',
  gau: 'Phong cách "Gấu hài hước": hóm hỉnh, bắt trend TikTok, lầy lội duyên dáng nhưng vẫn giữ đúng ý chính của câu nói.',
  review: 'Phong cách Review phim / Thuyết minh súc tích: nhịp nhanh, gãy gọn, cuốn hút, nhấn nhá kịch tính.',
  sales: 'Phong cách Bán hàng / Review sản phẩm chốt đơn: tự nhiên, cuốn hút, nhấn mạnh công dụng/điểm nổi bật sát ý gốc.',
  knowledge: 'Phong cách Kiến thức / Tin tức chuyên nghiệp: súc tích, chuẩn xác, khách quan, mạch lạc.',
  ancient: 'Phong cách Cổ trang: dùng từ Hán-Việt mềm mại tự nhiên (ta/ngươi, bổn vương, cô nương, điện hạ...), giàu khí chất.',
  xianxia: 'Phong cách Tiên hiệp / Huyền huyễn: sử dụng thuật ngữ tu tiên (đạo hữu, tiền bối, linh khí, độ kiếp...) mượt mà.',
  ceo: 'Phong cách Tổng tài / Ngôn tình đô thị: ngôn từ sắc sảo, sang chảnh, kịch tính chuẩn phim ngắn tổng tài.',
};

const GROQ_CHAT_MODELS = [
  'llama-3.3-70b-versatile',
  'qwen/qwen3-32b',
  'openai/gpt-oss-120b',
  'llama-3.1-8b-instant',
];

const GEMINI_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-flash-latest',
];

export function parseApiKeys(raw) {
  const seen = new Set();
  for (const part of String(raw || '').split(/[\r\n,;\s]+/)) {
    const k = part.trim();
    if (k.length >= 15) seen.add(k);
  }
  return [...seen];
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

async function resolveGeminiModels(apiKey) {
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!r.ok) return GEMINI_FALLBACK_MODELS;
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
    for (const pref of ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-2.0-flash']) {
      if (list.includes(pref)) ordered.push(pref);
    }
    for (const m of list) {
      if (!ordered.includes(m)) ordered.push(m);
    }
    for (const fb of GEMINI_FALLBACK_MODELS) {
      if (!ordered.includes(fb)) ordered.push(fb);
    }
    return ordered.slice(0, 8);
  } catch {
    return GEMINI_FALLBACK_MODELS;
  }
}

async function callGeminiJsonOrText(apiKeys, contents, signal) {
  const models = await resolveGeminiModels(apiKeys[0]);
  let lastErr = null;
  for (let ki = 0; ki < apiKeys.length; ki++) {
    const key = apiKeys[ki];
    for (const model of models) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      try {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              contents,
              generationConfig: {
                temperature: 0.35,
                maxOutputTokens: 8192,
              },
            }),
          }
        );
        if (r.status === 429 || r.status === 503) {
          lastErr = new Error(`Gemini ${model} quá tải (${r.status}), đang chuyển model khác...`);
          continue;
        }
        if (!r.ok) {
          const txt = await r.text();
          lastErr = new Error(`Gemini ${model} (${r.status}): ${txt.slice(0, 160)}`);
          continue;
        }
        const data = await r.json();
        const text = (data?.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || '')
          .join('\n')
          .trim();
        if (text) return text;
      } catch (e) {
        if (e.name === 'AbortError') throw new Error('Đã hủy tác vụ.');
        lastErr = e;
      }
    }
  }
  throw lastErr || new Error('Không gọi được Gemini AI. Hãy kiểm tra lại Gemini API Key.');
}

async function callGroqChat(groqKeys, systemPrompt, userPrompt, signal) {
  let lastErr = null;
  for (const key of groqKeys) {
    for (const model of GROQ_CHAT_MODELS) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      try {
        const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          signal,
          body: JSON.stringify({
            model,
            temperature: 0.35,
            max_tokens: 3072,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
          }),
        });
        if (r.status === 429 || r.status === 503) {
          lastErr = new Error(`Groq ${model} chạm giới hạn (${r.status})`);
          continue;
        }
        if (!r.ok) {
          const t = await r.text();
          lastErr = new Error(`Groq ${model} (${r.status}): ${t.slice(0, 160)}`);
          continue;
        }
        const data = await r.json();
        const content = data?.choices?.[0]?.message?.content?.trim();
        if (content) return content;
      } catch (e) {
        if (e.name === 'AbortError') throw new Error('Đã hủy tác vụ.');
        lastErr = e;
      }
    }
  }
  throw lastErr || new Error('Groq dịch thất bại.');
}

function parseNumberedLines(rawText, count) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/```/g, '')
    .trim();

  // Try JSON array first
  try {
    const jMatch = cleaned.match(/\[[\s\S]*\]/);
    if (jMatch) {
      const arr = JSON.parse(jMatch[0]);
      if (Array.isArray(arr) && arr.length > 0) {
        return arr.map((x) => (typeof x === 'string' ? x : (x?.vi || x?.text || ''))).map((s) => String(s || '').trim());
      }
    }
  } catch {}

  const map = new Map();
  for (const line of cleaned.split('\n')) {
    const m = line.trim().match(/^\[?(\d+)\]?[.):\-\s]+(.+)$/);
    if (m) {
      const idx = Number(m[1]) - 1;
      if (idx >= 0 && idx < count) map.set(idx, m[2].trim());
    }
  }

  if (map.size >= Math.ceil(count * 0.5)) {
    return Array.from({ length: count }, (_, i) => map.get(i) || '');
  }

  const plain = cleaned.split('\n').map((s) => s.trim()).filter(Boolean);
  return Array.from({ length: count }, (_, i) => plain[i] || '');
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
    return 'CHUYÊN GIA TIẾNG TRUNG → TIẾNG VIỆT: Dịch mượt khẩu ngữ Douyin/phim Hoa ngữ, sửa lỗi từ đồng âm Whisper theo ngữ cảnh, đồng nhất tên Hán-Việt & vai vế.\n';
  }
  return (
    'CHUYÊN GIA BẢN ĐỊA HÓA ĐA NGÔN NGỮ (TRUNG / ANH / NHẬT → TIẾNG VIỆT):\n' +
    '- Tiếng Anh: đổi bị động sang chủ động, dịch mượt thành ngữ/tiếng lóng, xưng hô linh hoạt.\n' +
    '- Tiếng Nhật: đọc hết động từ/phủ định cuối câu, khôi phục chủ ngữ ẩn, chuyển kính ngữ sang xưng hô Việt tự nhiên.\n' +
    '- Tiếng Trung: sửa lỗi từ đồng âm theo ngữ cảnh, đồng nhất tên riêng & vai vế.\n'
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
 * Groq Whisper ASR + Batch Vietnamese Translation (Super Fast!)
 */
export async function translateWithGroq({ wavBlob, durationSec, groqApiKey, geminiApiKey, styles, glossary = '', sourceLang = 'auto', onProgress, signal }) {
  const groqKeys = parseApiKeys(groqApiKey);
  const geminiKeys = parseApiKeys(geminiApiKey);
  if (!groqKeys.length) throw new Error('Chưa nhập Groq API Key.');

  const reqLang = ['en', 'ja', 'zh'].includes(sourceLang) ? sourceLang : 'auto';
  onProgress?.(18, '⚡ Groq Whisper đang nghe chép giọng nói...');

  let whisperData = null;
  let lastErr = null;
  for (const key of groqKeys) {
    for (const model of ['whisper-large-v3-turbo', 'whisper-large-v3']) {
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      try {
        const fd = new FormData();
        fd.append('file', wavBlob, 'audio.wav');
        fd.append('model', model);
        fd.append('response_format', 'verbose_json');
        fd.append('temperature', '0');
        if (reqLang === 'en') {
          fd.append('language', 'en');
          fd.append('prompt', "Hello, let's check this out carefully.");
        } else if (reqLang === 'ja') {
          fd.append('language', 'ja');
          fd.append('prompt', 'こんにちは。今日はよろしくお願いします。');
        } else if (reqLang === 'zh') {
          fd.append('language', 'zh');
          fd.append('prompt', '你好，欢迎观看今天的视频。');
        }

        const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}` },
          body: fd,
          signal,
        });
        if (!r.ok) {
          const t = await r.text();
          lastErr = new Error(`Whisper ${model} (${r.status}): ${t.slice(0, 150)}`);
          continue;
        }
        whisperData = await r.json();
        break;
      } catch (e) {
        if (e.name === 'AbortError') throw new Error('Đã hủy tác vụ.');
        lastErr = e;
      }
    }
    if (whisperData) break;
  }

  if (!whisperData) throw lastErr || new Error('Groq Whisper không nhận diện được âm thanh.');

  let rawSegs = (whisperData.segments || [])
    .filter((s) => !isWhisperHallucination(s.text, Number(s.no_speech_prob) || 0))
    .map((s) => ({
      start: Math.max(0, Number(s.start) || 0),
      end: Math.min(durationSec || 9999, Math.max((Number(s.start) || 0) + 0.3, Number(s.end) || 0.5)),
      orig: String(s.text || '').trim(),
    }))
    .filter((s) => s.orig.length > 0);

  if (!rawSegs.length && whisperData.text?.trim()) {
    rawSegs = [{ start: 0, end: Math.max(2, durationSec || 5), orig: whisperData.text.trim() }];
  }
  if (!rawSegs.length) {
    throw new Error('Không nghe thấy lời thoại trong video. Nếu video chỉ có chữ trên hình, hãy dùng Gemini API Key + bật "Đọc chữ trên hình"!');
  }

  onProgress?.(32, `💬 Đã nghe chép ${rawSegs.length} câu — đang dịch sang tiếng Việt...`);

  const detectedLang = reqLang !== 'auto' ? reqLang : String(whisperData.language || 'auto').toLowerCase();
  const langInst = buildSourceLangInstruction(detectedLang);
  const styleInst = buildStyleInstruction(styles);
  const glossInst = buildGlossaryInstruction(glossary);
  const sysPrompt =
    `Bạn là biên dịch viên phụ đề video chuyên nghiệp sang tiếng Việt.\n` +
    langInst +
    `YÊU CẦU PHONG CÁCH: ${styleInst}\n` +
    glossInst +
    `QUY TẮC BẮT BUỘC:\n` +
    `- Dịch đủ từng câu đúng theo số thứ tự [1], [2], ...\n` +
    `- Mỗi câu ngắn gọn, tự nhiên, dễ đọc khi lồng tiếng.\n` +
    `- Không giải thích, không thêm lời bình luận, không để sót chữ Trung/Nhật/Anh chưa dịch.\n` +
    `- Xuất đúng định dạng:\n[1] Câu tiếng Việt 1\n[2] Câu tiếng Việt 2`;

  const batchSize = 25;
  const translatedCues = [];

  for (let start = 0; start < rawSegs.length; start += batchSize) {
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    const slice = rawSegs.slice(start, start + batchSize);
    const userPrompt = slice.map((s, i) => `[${i + 1}] ${s.orig}`).join('\n');

    let outText = '';
    try {
      outText = await callGroqChat(groqKeys, sysPrompt, userPrompt, signal);
    } catch (e) {
      if (geminiKeys.length) {
        outText = await callGeminiJsonOrText(
          geminiKeys,
          [{ parts: [{ text: `${sysPrompt}\n\nDịch các câu sau:\n${userPrompt}` }] }],
          signal
        );
      } else {
        throw e;
      }
    }

    const lines = parseNumberedLines(outText, slice.length);
    for (let i = 0; i < slice.length; i++) {
      translatedCues.push({
        start: slice[i].start,
        end: slice[i].end,
        text: lines[i] || slice[i].orig,
      });
    }

    const pct = 32 + Math.round(((start + slice.length) / rawSegs.length) * 20);
    onProgress?.(pct, `💬 Đã dịch ${Math.min(start + slice.length, rawSegs.length)}/${rawSegs.length} câu...`);
  }

  const finalCues = applyGlossaryToCues(translatedCues, glossary);
  return {
    cues: finalCues,
    srt: formatSrt(finalCues),
    engine: 'groq',
  };
}

/**
 * Sample a few lightweight JPEG frames from video for Gemini Vision subtitle reading
 */
async function sampleVisionFrames(videoEl, durationSec, maxFrames = 10) {
  const frames = [];
  const count = Math.max(2, Math.min(maxFrames, Math.ceil(durationSec / 6)));
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 512 / Math.max(videoEl.videoWidth || 512, videoEl.videoHeight || 512));
  canvas.width = Math.max(160, Math.round((videoEl.videoWidth || 512) * scale));
  canvas.height = Math.max(160, Math.round((videoEl.videoHeight || 512) * scale));
  const ctx = canvas.getContext('2d');

  for (let i = 0; i < count; i++) {
    const t = Math.min(Math.max(0.2, durationSec - 0.2), ((i + 0.5) / count) * durationSec);
    await new Promise((resolve) => {
      const onSeeked = () => { videoEl.removeEventListener('seeked', onSeeked); resolve(); };
      videoEl.addEventListener('seeked', onSeeked, { once: true });
      videoEl.currentTime = t;
    });
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const b64 = canvas.toDataURL('image/jpeg', 0.65).split(',')[1];
    if (b64) frames.push({ time: t.toFixed(1), b64 });
  }
  return frames;
}

/**
 * Gemini Direct Multimodal Audio (+ optional Vision frames) -> Vietnamese SRT
 */
export async function translateWithGemini({ wavBlob, videoEl, durationSec, geminiApiKey, styles, glossary = '', sourceLang = 'auto', preferVision, onProgress, signal }) {
  const geminiKeys = parseApiKeys(geminiApiKey);
  if (!geminiKeys.length) throw new Error('Chưa nhập Gemini API Key.');

  onProgress?.(20, '🤖 Đang chuẩn bị âm thanh gửi Gemini AI...');
  const audioB64 = await blobToBase64(wavBlob);

  const parts = [];
  if (preferVision && videoEl && durationSec > 0) {
    onProgress?.(25, '🎯 Đang chụp khung hình để Gemini đọc chữ gốc...');
    const frames = await sampleVisionFrames(videoEl, durationSec, 8);
    for (const f of frames) {
      parts.push({ text: `[Khung hình tại ${f.time}s]` });
      parts.push({ inlineData: { mimeType: 'image/jpeg', data: f.b64 } });
    }
  }

  const langInst = buildSourceLangInstruction(sourceLang);
  const styleInst = buildStyleInstruction(styles);
  const glossInst = buildGlossaryInstruction(glossary);
  parts.push({
    inlineData: { mimeType: 'audio/wav', data: audioB64 },
  });
  parts.push({
    text:
      `Hãy nghe toàn bộ âm thanh (và đọc chữ trên khung hình nếu có) của video dài ${durationSec.toFixed(1)} giây này, sau đó tạo phụ đề SRT tiếng Việt hoàn chỉnh.\n` +
      langInst +
      `PHONG CÁCH DỊCH: ${styleInst}\n` +
      glossInst +
      `QUY TẮC BẮT BUỘC:\n` +
      `1. Xuất ĐÚNG định dạng SRT chuẩn (00:00:00,000 --> 00:00:03,000).\n` +
      `2. Mốc thời gian bám sát lời nói thực tế, không vượt quá ${durationSec.toFixed(1)} giây.\n` +
      `3. Mỗi câu phụ đề ngắn gọn, súc tích, dễ nghe khi lồng tiếng Việt.\n` +
      `4. CHỈ xuất nội dung SRT, KHÔNG giải thích hay thêm bất kỳ chữ thừa nào.`,
  });

  onProgress?.(32, '🤖 Gemini AI đang nghe hiểu & dịch phụ đề tiếng Việt...');
  const rawResp = await callGeminiJsonOrText(geminiKeys, [{ parts }], signal);
  let cues = parseSrt(rawResp);

  // Clamp timestamps to video duration
  cues = cues
    .map((c) => ({
      start: Math.max(0, Math.min(durationSec - 0.2, c.start)),
      end: Math.max(0.25, Math.min(durationSec, c.end)),
      text: c.text,
    }))
    .filter((c) => c.end > c.start && c.text.trim().length > 0);

  if (!cues.length) {
    throw new Error('Gemini không trả về phụ đề SRT hợp lệ. Thử bấm lại hoặc thêm Groq Key miễn phí!');
  }

  const finalCues = applyGlossaryToCues(cues, glossary);
  onProgress?.(50, `✅ Gemini đã dịch xong ${finalCues.length} câu phụ đề!`);
  return {
    cues: finalCues,
    srt: formatSrt(finalCues),
    engine: 'gemini',
  };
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

  const gKeys = parseApiKeys(geminiApiKey);
  const qKeys = parseApiKeys(groqApiKey);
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
