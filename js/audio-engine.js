/**
 * Client-Side Web Audio Engine (0đ Server Cost, iOS Safari RAM-Safe):
 *  - Extracts compact 16kHz Mono 16-bit WAV (~1.9 MB/min) for Groq/Gemini AI
 *  - Calls /api/tts for Vietnamese dubbing with bounded concurrency (2 workers)
 *  - Mixes Original Audio + Time-Aligned Vietnamese TTS + Auto-Ducked Looping BGM via OfflineAudioContext
 */

import { API_BASE } from './api-config.js?v=805';
import { extractSpeakerTag } from './srt.js?v=805';
import { stripSfxTags, scheduleSfxEventsInOffline } from './sfx-engine.js?v=805';
import { finalSanitizeTts } from './viral-subtitles.js?v=805';

function getAudioCtxClass() {
  return window.AudioContext || window.webkitAudioContext;
}

function getOfflineAudioCtxClass() {
  return window.OfflineAudioContext || window.webkitOfflineAudioContext;
}

export function encodePcm16Wav(float32Samples, sampleRate) {
  const dataLen = float32Samples.length * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const dv = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + dataLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, dataLen, true);

  let off = 44;
  for (let i = 0; i < float32Samples.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Samples[i]));
    dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/**
 * Decode an audio/video File into an AudioBuffer safely on iOS Safari.
 * Avoids wasteful .slice(0) RAM duplication when we already own the ArrayBuffer!
 */
function decodeAudioDataSafe(ctx, arrayBuffer, needCopy = false) {
  const input = needCopy ? arrayBuffer.slice(0) : arrayBuffer;
  return new Promise((resolve, reject) => {
    try {
      const p = ctx.decodeAudioData(input, resolve, reject);
      if (p && typeof p.then === 'function') {
        p.then(resolve, reject);
      }
    } catch (e) {
      reject(e);
    }
  });
}

export async function decodeMediaAudio(blobOrFile) {
  const AC = getAudioCtxClass();
  const ctx = new AC();
  try {
    const ab = await blobOrFile.arrayBuffer();
    const decoded = await decodeAudioDataSafe(ctx, ab, false);
    return decoded;
  } catch {
    return null; // Video has no audio track or unsupported audio codec
  } finally {
    try { await ctx.close(); } catch {}
  }
}

/**
 * Lightweight client-side RMS Voice Activity Detection (VAD) on 16kHz mono PCM.
 * Returns merged speech intervals [{ start, end }] and 50ms RMS energy array for silence-boundary splitting.
 */
function analyzeSpeechEnvelope(mono, sampleRate = 16000) {
  const frameSamples = Math.max(160, Math.round(sampleRate * 0.05)); // 50ms frames
  const frameCount = Math.floor(mono.length / frameSamples);
  if (frameCount <= 0) return { rms: new Float32Array(0), frameSec: 0.05, speechIntervals: [] };
  const rms = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const base = f * frameSamples;
    let sumSq = 0;
    for (let i = 0; i < frameSamples; i += 2) {
      const v = mono[base + i];
      sumSq += v * v;
    }
    rms[f] = Math.sqrt(sumSq / (frameSamples * 0.5));
  }
  // Adaptive noise floor (25th percentile) & speech threshold
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const p25 = sorted[Math.floor(sorted.length * 0.25)] || 0;
  const p85 = sorted[Math.floor(sorted.length * 0.85)] || 0.05;
  const thr = Math.max(0.011, Math.min(p85 * 0.42, p25 * 2.3 + 0.008));

  const frameSec = frameSamples / sampleRate;
  const raw = [];
  let inSpeech = false;
  let startF = 0;
  for (let f = 0; f < frameCount; f++) {
    if (rms[f] >= thr) {
      if (!inSpeech) {
        inSpeech = true;
        startF = f;
      }
    } else if (inSpeech) {
      inSpeech = false;
      raw.push({ start: startF * frameSec, end: f * frameSec });
    }
  }
  if (inSpeech) raw.push({ start: startF * frameSec, end: frameCount * frameSec });

  // Merge tiny pauses (< 0.28s) and drop brief noise spikes (< 0.12s)
  const merged = [];
  for (const iv of raw) {
    if (merged.length && iv.start - merged[merged.length - 1].end <= 0.28) {
      merged[merged.length - 1].end = iv.end;
    } else {
      merged.push({ ...iv });
    }
  }
  const speechIntervals = merged.filter((iv) => (iv.end - iv.start) >= 0.12);
  return { rms, frameSec, speechIntervals };
}

/**
 * Slice 16kHz mono PCM at natural silence valleys into ~32-42s windows for Gemini Direct Audio.
 * Prevents Gemini's 10-30s timestamp drift & sentence merging on long 1-10m videos!
 */
function buildSilenceAlignedChunks(mono, sampleRate, rms, frameSec, speechIntervals, targetSec = 35, minSec = 26, maxSec = 44) {
  const totalDur = mono.length / sampleRate;
  if (totalDur <= maxSec + 4) {
    return [{
      startSec: 0,
      endSec: totalDur,
      blob: encodePcm16Wav(mono, sampleRate),
      speechIntervals: speechIntervals.map((iv) => ({ start: iv.start, end: iv.end })),
    }];
  }

  const cuts = [0];
  let cursor = 0;
  while (totalDur - cursor > maxSec + 4) {
    const ideal = cursor + targetSec;
    const lo = Math.max(cursor + minSec, ideal - 8);
    const hi = Math.min(totalDur - 10, cursor + maxSec);
    if (hi <= lo) break;
    // Find quietest 150ms (3-frame) energy valley in [lo, hi]
    const fLo = Math.max(1, Math.floor(lo / frameSec));
    const fHi = Math.min(rms.length - 2, Math.ceil(hi / frameSec));
    let bestF = Math.round(ideal / frameSec);
    let bestScore = Infinity;
    for (let f = fLo; f <= fHi; f++) {
      const avgE = (rms[f - 1] + rms[f] + rms[f + 1]) / 3;
      const distPenalty = Math.abs(f * frameSec - ideal) * 0.0012;
      const score = avgE + distPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestF = f;
      }
    }
    const cutSec = Math.max(cursor + minSec, Math.min(totalDur - 6, bestF * frameSec));
    cuts.push(cutSec);
    cursor = cutSec;
  }
  cuts.push(totalDur);

  const chunks = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const stSec = cuts[i];
    const enSec = cuts[i + 1];
    const sIdx = Math.max(0, Math.round(stSec * sampleRate));
    const eIdx = Math.min(mono.length, Math.round(enSec * sampleRate));
    if (eIdx <= sIdx + sampleRate * 0.2) continue;
    const localSpeech = [];
    for (const iv of speechIntervals) {
      if (iv.end <= stSec + 0.05 || iv.start >= enSec - 0.05) continue;
      localSpeech.push({
        start: Math.max(0, iv.start - stSec),
        end: Math.min(enSec - stSec, iv.end - stSec),
      });
    }
    chunks.push({
      startSec: stSec,
      endSec: enSec,
      blob: encodePcm16Wav(mono.subarray(sIdx, eIdx), sampleRate),
      speechIntervals: localSpeech,
    });
  }
  return chunks;
}

/**
 * Extract compact 16kHz Mono WAV (+ 4-minute WAV chunks for Groq Whisper + 35s silence-cut chunks for Gemini Direct Audio!).
 * When keepOrigBuffer=false (e.g., origVol=0), releases the huge decoded 48kHz stereo AudioBuffer immediately (~230MB saved on 10m video!).
 */
export async function extractAudio16kWav(videoFile, onProgress, { keepOrigBuffer = true, chunkSec = 240 } = {}) {
  onProgress?.(8, '🎧 Đang tách âm thanh chuẩn 16kHz ngay trên máy...');
  const decoded = await decodeMediaAudio(videoFile);
  if (!decoded || decoded.duration <= 0.1) {
    return { wavBlob: null, wavChunks: [], geminiChunks: [], speechIntervals: [], origBuffer: null };
  }

  const targetRate = 16000;
  const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const OAC = getOfflineAudioCtxClass();
  const offline = new OAC(1, targetLength, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  // v8.0.5: Zero-RAM native Web Audio voice cleanup before Whisper ASR
  // (cuts street wind / boat rumble / low bass <95Hz & gently levels quiet voices so Whisper hears dialects cleanly!)
  try {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    hp.Q.value = 0.7;
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 18;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.15;
    src.connect(hp);
    hp.connect(comp);
    comp.connect(offline.destination);
  } catch {
    src.connect(offline.destination);
  }
  src.start(0);

  const rendered = await offline.startRendering();
  const mono = rendered.getChannelData(0);
  const totalDur = rendered.duration || decoded.duration;

  // Analyze speech envelope once for BOTH silence-cut Gemini chunking & timestamp onset snapping
  const { rms, frameSec, speechIntervals } = analyzeSpeechEnvelope(mono, targetRate);
  const geminiChunks = buildSilenceAlignedChunks(mono, targetRate, rms, frameSec, speechIntervals, 35, 26, 44);

  // Slice into <= chunkSec (default 4-min ~7.6MB) WAV chunks for rock-solid Groq Whisper on 4G & long videos
  const maxChunkSamples = Math.max(targetRate * 60, Math.round(chunkSec * targetRate));
  const wavChunks = [];
  if (mono.length <= maxChunkSamples + targetRate * 15) {
    const single = encodePcm16Wav(mono, targetRate);
    wavChunks.push({ startSec: 0, endSec: totalDur, blob: single });
  } else {
    for (let off = 0; off < mono.length; off += maxChunkSamples) {
      const end = Math.min(mono.length, off + maxChunkSamples);
      const sub = mono.subarray(off, end);
      wavChunks.push({
        startSec: off / targetRate,
        endSec: end / targetRate,
        blob: encodePcm16Wav(sub, targetRate),
      });
    }
  }

  // Only keep full monolithic wavBlob for <= 6 min videos; longer videos use chunked blobs to save RAM!
  const wavBlob = wavChunks.length === 1
    ? wavChunks[0].blob
    : (totalDur <= 420 ? encodePcm16Wav(mono, targetRate) : wavChunks[0].blob);

  return {
    wavBlob,
    wavChunks,
    geminiChunks,
    speechIntervals,
    origBuffer: keepOrigBuffer ? decoded : null,
  };
}

/**
 * Normalize Vietnamese text ONLY for TTS speech synthesis (keeps on-screen subtitles untouched!).
 * Fixes common Vietnamese TTS quirks: "A Hương" -> "a Hương" (prevents "Anh Hương"),
 * "series" -> "sê ri", "5-5" -> "năm năm" (prevents "năm đến năm"), English loanwords, etc.
 */
export function normalizeTextForTts(raw) {
  let s = finalSanitizeTts(extractSpeakerTag(String(raw || '').replace(/\s+/g, ' ')).text);
  if (!s) return '';

  // 0. Strip stage directions, emojis & non-speech annotations so TTS NEVER speaks "(nhạc nền)" or "[SFX:...]"!
  s = s
    .replace(/[\[(]\s*(?:nhạc(?:\s+nền)?|âm\s+nhạc|tiếng\s+cười|cười|vỗ\s+tay|tiếng\s+vỗ\s+tay|im\s+lặng|music|applause|laughter|bgm|sfx|sound\s+effect)[^\]\)]{0,28}[\])]/gi, ' ')
    .replace(/[♪♫]+[^♪♫]*[♪♫]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/[♪♫*#`_{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  // 1. Ratios like "5-5", "7-3", "50/50" -> natural spoken Vietnamese (never "5 đến 5"!), preserving dates like "ngày 2/9"
  const numWord = { '0': 'không', '1': 'một', '2': 'hai', '3': 'ba', '4': 'bốn', '5': 'năm', '6': 'sáu', '7': 'bảy', '8': 'tám', '9': 'chín', '10': 'mười' };
  s = s.replace(/(?<!(?:ngày|mùng|tháng)\s)\b([0-9]|10)\s*[-–/]\s*([0-9]|10)\b/gi, (m, a, b) => {
    return `${numWord[a] || a} ${numWord[b] || b}`;
  });
  s = s.replace(/\b50\s*[-–/]\s*50\b/g, 'năm mươi năm mươi');

  // 2. Chinese-Vietnamese names "A Hương", "A Cường", "A Bảo"... -> lowercase "a " so BV074 NEVER reads "Anh Hương"!
  s = s.replace(/(^|[\s,;:.!?("“])A\s+([A-ZÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼẾỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴÝỶỸ][a-zàáâãèéêìíòóôõùúăđĩũơưạảấầẨẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵýỷỹ]+)/g, '$1a $2');

  // 3. Common foreign loanwords frequently mispronounced by Vietnamese TTS
  const phoneticMap = [
    [/\bseries\b/gi, 'sê ri'],
    [/\bseri\b/gi, 'sê ri'],
    [/\breview\b/gi, 'ri viu'],
    [/\bspoiler\b/gi, 'spoi lơ'],
    [/\bplot\s+twist\b/gi, 'bẻ lái'],
    [/\bboss\b/gi, 'bót'],
    [/\bteam\b/gi, 'tim'],
    [/\bclip\b/gi, 'cờ líp'],
    [/\btrend\b/gi, 'chen'],
    [/\bview\b/gi, 'viu'],
    [/\bfollow\b/gi, 'pho lâu'],
    [/\bcomment\b/gi, 'com men'],
    [/\bCEO\b/g, 'xi i ô'],
    [/\bVIP\b/g, 'víp'],
    [/\bIQ\b/g, 'ai qui'],
    [/\bAI\b/g, 'ây ai'],
    [/\bDNA\b/g, 'đê en a'],
    [/\bFBI\b/g, 'ép bi ai'],
    [/\bNYPD\b/g, 'cảnh sát Niu Oóc'],
  ];
  for (const [re, rep] of phoneticMap) {
    s = s.replace(re, rep);
  }

  // 4. Clean awkward punctuation clusters that break TTS prosody & reject punctuation-only strings
  s = s.replace(/[“”"«»()[\]{}]/g, ' ').replace(/\s*[-–—]{2,}\s*/g, ', ').replace(/\s+/g, ' ').trim();
  if (!/[a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF]/.test(s)) return '';
  return s;
}

/**
 * Fetch a single TTS clip via /api/tts and decode to AudioBuffer.
 */
export async function synthesizeSingleTts({ text, voice, rate, geminiKey, signal }) {
  const spokenText = normalizeTextForTts(text) || String(text || '').trim();
  const token = (typeof localStorage !== 'undefined' && localStorage.getItem('vl_ios_auth_token')) || '';
  const deviceHash = (typeof localStorage !== 'undefined' && localStorage.getItem('vl_ios_device_hash')) || '';
  let r = null;
  let lastNetErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
    try {
      r = await fetch(`${API_BASE}/tts`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          'X-VL-Token': token,
          'X-VL-Device': deviceHash,
        },
        signal,
        body: JSON.stringify({ text: spokenText, voice, rate, geminiKey }),
      });
      lastNetErr = null;
      break;
    } catch (e) {
      if (e?.name === 'AbortError' || signal?.aborted) throw new Error('Đã hủy tác vụ.');
      lastNetErr = e;
      if (attempt < 2) await new Promise((res) => setTimeout(res, 350 * (attempt + 1)));
    }
  }
  if (lastNetErr || !r) {
    throw new Error('Mất kết nối mạng khi tạo giọng đọc (Safari iOS). Hãy kiểm tra Wi-Fi/4G hoặc tải lại trang rồi thử lại!');
  }
  if (!r.ok) {
    let msg = `Lỗi tạo giọng (${r.status})`;
    try {
      const j = await r.json();
      if (j.error) msg = j.error;
    } catch {}
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  const provider = r.headers.get('X-TTS-Provider') || 'edge';
  const blob = await r.blob();
  return { blob, provider };
}

/**
 * Voice Consistency Tracker: prevents alternating back-and-forth between primary & fallback voices
 * when Edge-TTS or Gemini TTS hits rate limits mid-video!
 */
function canonicalVoiceFamily(provider, requestedVoice) {
  const p = String(provider || '').toLowerCase();
  const isMale = /NamMinh|Puck|Fenrir|Charon|studio_nam/i.test(String(requestedVoice || ''));
  if (p === 'nam' || p === 'nam-fallback') return 'studio_nam';
  if (p === 'hoaimy' || p === 'hoaimy-fallback') return 'studio_nu';
  if (p === 'google' || p === 'google-fallback') return 'google-vi';
  if (p === 'edge' || p === 'edge-fallback') return isMale ? 'vi-VN-NamMinhNeural' : 'edge-hoaimy';
  if (p === 'gemini') return String(requestedVoice || 'gemini:Zephyr');
  return String(requestedVoice || 'studio_nu');
}

function createVoiceConsistencyGuard() {
  const lockedVoice = new Map(); // requestedVoice -> locked replacement voice
  return {
    resolve(requestedVoice) {
      return lockedVoice.get(requestedVoice) || requestedVoice;
    },
    record(requestedVoice, provider) {
      if (!provider || !provider.includes('fallback')) return;
      // Lock immediately on first fallback so voice NEVER ping-pongs mid-video!
      if (!lockedVoice.has(requestedVoice)) {
        lockedVoice.set(requestedVoice, canonicalVoiceFamily(provider, requestedVoice));
      }
    },
    getLocked(requestedVoice) {
      return lockedVoice.get(requestedVoice) || '';
    },
  };
}

function getOptimalTtsWorkerCount({ voice, multiSpeaker, maleVoice, femaleVoice, cueCount }) {
  const activeVoices = multiSpeaker ? [maleVoice, femaleVoice] : [voice];
  const usesGemini = activeVoices.some((v) => String(v).startsWith('gemini:'));
  const usesEdge = activeVoices.some((v) => String(v) === 'vi-VN-NamMinhNeural');
  const allFastVolc = activeVoices.every((v) => ['vi-VN-HoaiMyNeural', 'studio_nu', 'studio_nam'].includes(String(v)));
  if (usesGemini || usesEdge) return Math.min(2, Math.max(1, cueCount));
  if (allFastVolc) return Math.min(6, Math.max(1, cueCount));
  return Math.min(4, Math.max(1, cueCount));
}

/**
 * Synthesize all SRT cues in parallel with voice-consistency lock.
 */
export async function synthesizeAllCues({ cues, voice, speed, geminiKey, multiSpeaker = false, maleVoice = 'vi-VN-NamMinhNeural', femaleVoice = 'vi-VN-HoaiMyNeural', audioCtx = null, onProgress, signal }) {
  const AC = getAudioCtxClass();
  const ownsDecodeCtx = !audioCtx || audioCtx.state === 'closed';
  const decodeCtx = ownsDecodeCtx ? new AC() : audioCtx;
  const results = new Array(cues.length).fill(null);
  const voiceGuard = createVoiceConsistencyGuard();
  let completed = 0;
  let nextIndex = 0;
  let nonEmptyCount = 0;
  let validCount = 0;
  let fatalErr = null;
  let firstErr = null;
  // Serialize decodeAudioData on iOS Safari while keeping network TTS fetches parallel!
  let decodeChain = Promise.resolve();
  const safeDecodeQueued = (ab) => {
    const p = decodeChain.then(() => decodeAudioDataSafe(decodeCtx, ab));
    decodeChain = p.catch(() => {});
    return p;
  };

  async function worker() {
    while (nextIndex < cues.length) {
      if (fatalErr) return;
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      const idx = nextIndex++;
      const cue = cues[idx];
      const rawText = String(cue.text || '').replace(/\n+/g, ' ').trim();
      const { speaker, text: strippedText } = extractSpeakerTag(rawText);
      const text = normalizeTextForTts(strippedText);
      let reqVoice = voice;
      if (multiSpeaker && speaker) {
        reqVoice = speaker === 'M' ? (maleVoice || voice) : (femaleVoice || voice);
      }
      if (!text) {
        completed++;
        continue;
      }
      nonEmptyCount++;

      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (fatalErr) return;
        try {
          const cueVoice = voiceGuard.resolve(reqVoice);
          const { blob, provider } = await synthesizeSingleTts({
            text,
            voice: cueVoice,
            rate: speed,
            geminiKey,
            signal,
          });
          voiceGuard.record(reqVoice, provider);
          const ab = await blob.arrayBuffer();
          if (!ab || ab.byteLength < 128) throw new Error('File âm thanh TTS trả về bị rỗng.');
          const audioBuf = await safeDecodeQueued(ab);
          if (!audioBuf || audioBuf.duration <= 0.02) throw new Error('Không giải mã được âm thanh TTS.');
          results[idx] = {
            cueIdx: idx,
            start: cue.start,
            end: cue.end,
            buffer: audioBuf,
            provider,
            reqVoice,
            voiceFamily: canonicalVoiceFamily(provider, reqVoice),
            spokenText: text,
          };
          validCount++;
          lastErr = null;
          break;
        } catch (e) {
          if (e.name === 'AbortError' || signal?.aborted) throw new Error('Đã hủy tác vụ.');
          if (e?.status === 401 || e?.status === 403) {
            fatalErr = e;
            throw e;
          }
          lastErr = e;
        }
      }
      if (lastErr) {
        if (!firstErr) firstErr = lastErr;
        // Keep pipeline resilient on single weird punctuation cue
        console.warn(`TTS cue #${idx + 1} skipped:`, lastErr.message);
      }

      completed++;
      const pct = 52 + Math.round((completed / Math.max(1, cues.length)) * 18);
      onProgress?.(pct, `🎙️ Đang tạo giọng lồng tiếng (${completed}/${cues.length} câu)...`);
    }
  }

  const workerCount = getOptimalTtsWorkerCount({ voice, multiSpeaker, maleVoice, femaleVoice, cueCount: cues.length });

  try {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  } finally {
    if (ownsDecodeCtx) {
      try { await decodeCtx.close(); } catch {}
    }
  }

  if (fatalErr) throw fatalErr;
  if (nonEmptyCount > 0 && validCount === 0) {
    throw new Error(
      firstErr?.message
        ? `Không tạo được giọng lồng tiếng nào: ${firstErr.message}`
        : 'Không tạo được giọng lồng tiếng nào. Vui lòng kiểm tra kết nối mạng hoặc thử đổi giọng!'
    );
  }

  return results.filter(Boolean);
}

/**
 * Synthesize all SRT cues in parallel into ULTRA-LIGHT compressed Blobs (~4MB total for 10 min!).
 * Prevents decoding 200+ PCM AudioBuffers into iPhone RAM all at once.
 */
export async function synthesizeAllCuesRaw({ cues, voice, speed, geminiKey, multiSpeaker = false, maleVoice = 'vi-VN-NamMinhNeural', femaleVoice = 'vi-VN-HoaiMyNeural', onProgress, signal }) {
  const results = new Array(cues.length).fill(null);
  const voiceGuard = createVoiceConsistencyGuard();
  let completed = 0;
  let nextIndex = 0;
  let nonEmptyCount = 0;
  let validCount = 0;
  let fatalErr = null;
  let firstErr = null;

  async function worker() {
    while (nextIndex < cues.length) {
      if (fatalErr) return;
      if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
      const idx = nextIndex++;
      const cue = cues[idx];
      const rawText = String(cue.text || '').replace(/\n+/g, ' ').trim();
      const { speaker, text: strippedText } = extractSpeakerTag(rawText);
      const text = normalizeTextForTts(strippedText);
      let reqVoice = voice;
      if (multiSpeaker && speaker) {
        reqVoice = speaker === 'M' ? (maleVoice || voice) : (femaleVoice || voice);
      }
      if (!text) {
        completed++;
        continue;
      }
      nonEmptyCount++;

      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (fatalErr) return;
        try {
          const cueVoice = voiceGuard.resolve(reqVoice);
          const { blob, provider } = await synthesizeSingleTts({
            text,
            voice: cueVoice,
            rate: speed,
            geminiKey,
            signal,
          });
          voiceGuard.record(reqVoice, provider);
          if (!blob || blob.size < 128) throw new Error('File âm thanh TTS trả về bị rỗng.');
          results[idx] = {
            cueIdx: idx,
            start: cue.start,
            end: cue.end,
            blob,
            provider,
            reqVoice,
            voiceFamily: canonicalVoiceFamily(provider, reqVoice),
            spokenText: text,
          };
          validCount++;
          lastErr = null;
          break;
        } catch (e) {
          if (e.name === 'AbortError' || signal?.aborted) throw new Error('Đã hủy tác vụ.');
          if (e?.status === 401 || e?.status === 403) {
            fatalErr = e;
            throw e;
          }
          lastErr = e;
        }
      }
      if (lastErr) {
        if (!firstErr) firstErr = lastErr;
        console.warn(`TTS raw cue #${idx + 1} skipped:`, lastErr.message);
      }

      completed++;
      const pct = 52 + Math.round((completed / Math.max(1, cues.length)) * 18);
      onProgress?.(pct, `🎙️ Đang tạo giọng lồng tiếng (${completed}/${cues.length} câu)...`);
    }
  }

  const workerCount = getOptimalTtsWorkerCount({ voice, multiSpeaker, maleVoice, femaleVoice, cueCount: cues.length });

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (fatalErr) throw fatalErr;
  if (nonEmptyCount > 0 && validCount === 0) {
    throw new Error(
      firstErr?.message
        ? `Không tạo được giọng lồng tiếng nào: ${firstErr.message}`
        : 'Không tạo được giọng lồng tiếng nào. Vui lòng kiểm tra kết nối mạng hoặc thử đổi giọng!'
    );
  }

  // POST-PASS VOICE UNIFICATION:
  // If parallel workers produced mixed voice families for the same speaker before fallback locked,
  // automatically re-synthesize the few minority outlier clips with the locked voice so 100% of the video uses 1 uniform voice!
  const validList = results.filter(Boolean);
  const byReq = new Map();
  for (const item of validList) {
    const arr = byReq.get(item.reqVoice) || [];
    arr.push(item);
    byReq.set(item.reqVoice, arr);
  }
  for (const [reqVoiceKey, items] of byReq.entries()) {
    const counts = new Map();
    for (const it of items) counts.set(it.voiceFamily, (counts.get(it.voiceFamily) || 0) + 1);
    if (counts.size <= 1) continue;
    const lockedFam = voiceGuard.getLocked(reqVoiceKey);
    let winningFam = lockedFam && counts.has(lockedFam) ? lockedFam : '';
    if (!winningFam) {
      let bestN = -1;
      for (const [fam, n] of counts.entries()) {
        if (n > bestN) { bestN = n; winningFam = fam; }
      }
    }
    const outliers = items.filter((it) => it.voiceFamily !== winningFam);
    if (outliers.length > 0 && outliers.length <= Math.max(8, Math.ceil(items.length * 0.45))) {
      onProgress?.(70, `🎯 Đang đồng bộ ${outliers.length} câu để 100% đều 1 chất giọng...`);
      for (const outItem of outliers) {
        if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
        try {
          const { blob, provider } = await synthesizeSingleTts({
            text: outItem.spokenText,
            voice: winningFam,
            rate: speed,
            geminiKey,
            signal,
          });
          if (blob && blob.size >= 128) {
            outItem.blob = blob;
            outItem.provider = provider;
            outItem.voiceFamily = canonicalVoiceFamily(provider, winningFam);
          }
        } catch {}
      }
    }
  }

  return validList;
}

/**
 * Pure-JS Pitch-Preserving WSOLA (Waveform Similarity Overlap-Add) Time-Stretcher!
 * Speeds up (ratio > 1.0) or slows down (ratio < 1.0) Vietnamese TTS speech WITHOUT changing vocal pitch
 * (100% eliminates chipmunk/Mickey Mouse distortion caused by AudioBufferSourceNode.playbackRate!).
 */
const HANN_WIN_CACHE = new Map();
function getHannWindow(len) {
  let w = HANN_WIN_CACHE.get(len);
  if (!w) {
    w = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (len - 1)));
    }
    HANN_WIN_CACHE.set(len, w);
  }
  return w;
}

export function timeStretchMonoWSOLA(input, sampleRate, ratio) {
  const r = Math.max(0.65, Math.min(1.65, Number(ratio) || 1.0));
  if (!input || input.length < 512 || Math.abs(r - 1.0) <= 0.025) {
    return input;
  }
  // 24ms Hann window, 50% overlap (12ms synthesis hop), ±7ms similarity search
  const winLen = Math.max(256, (Math.round(sampleRate * 0.024) & ~1));
  const synHop = winLen >> 1;
  const searchRadius = Math.max(32, Math.round(sampleRate * 0.007));
  const win = getHannWindow(winLen);

  const outLen = Math.max(winLen, Math.round(input.length / r));
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);

  // Copy first window smoothly
  const firstN = Math.min(winLen, input.length, outLen);
  for (let i = 0; i < firstN; i++) {
    out[i] += input[i] * win[i];
    norm[i] += win[i];
  }

  let prevInPos = 0;
  let outPos = synHop;
  const maxInStart = Math.max(0, input.length - winLen);

  while (outPos + winLen <= outLen) {
    const idealInPos = Math.min(maxInStart, Math.round(outPos * r));
    // Natural continuation point right after previous matched window's first half
    const refPos = Math.min(maxInStart, prevInPos + synHop);
    const lo = Math.max(0, idealInPos - searchRadius);
    const hi = Math.min(maxInStart, idealInPos + searchRadius);

    let bestPos = idealInPos;
    let bestCorr = -Infinity;
    // Fast decimated normalized cross-correlation over overlap half (synHop samples, stride 2)
    for (let cand = lo; cand <= hi; cand += 2) {
      let dot = 0;
      let eRef = 0;
      let eCand = 0;
      for (let j = 0; j < synHop; j += 2) {
        const a = input[refPos + j];
        const b = input[cand + j];
        dot += a * b;
        eRef += a * a;
        eCand += b * b;
      }
      const denom = Math.sqrt(eRef * eCand) + 1e-8;
      const corr = dot / denom;
      if (corr > bestCorr) {
        bestCorr = corr;
        bestPos = cand;
      }
    }

    for (let i = 0; i < winLen; i++) {
      const wv = win[i];
      out[outPos + i] += input[bestPos + i] * wv;
      norm[outPos + i] += wv;
    }
    prevInPos = bestPos;
    outPos += synHop;
  }

  for (let i = 0; i < outLen; i++) {
    const d = norm[i];
    if (d > 1e-4) out[i] /= d;
  }
  // Tiny 4ms de-click fade-in/out
  const fade = Math.min(Math.round(sampleRate * 0.004), outLen >> 2);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    out[i] *= g;
    out[outLen - 1 - i] *= g;
  }
  return out;
}

function buildPitchPreservedClipBuffer(audioCtx, srcBuf, offsetSec, durSec, stretchRatio) {
  const sr = srcBuf.sampleRate;
  const rawCh0 = srcBuf.getChannelData(0);
  const startIdx = Math.max(0, Math.min(rawCh0.length - 1, Math.floor(offsetSec * sr)));
  const endIdx = Math.max(startIdx + 1, Math.min(rawCh0.length, Math.ceil((offsetSec + durSec) * sr)));
  const slice = rawCh0.subarray(startIdx, endIdx);
  const processed = Math.abs(stretchRatio - 1.0) > 0.025
    ? timeStretchMonoWSOLA(slice, sr, stretchRatio)
    : slice;
  const outBuf = audioCtx.createBuffer(1, Math.max(1, processed.length), sr);
  outBuf.getChannelData(0).set(processed);
  return outBuf;
}

function trimSilenceBounds(buf) {
  const data = buf.getChannelData(0);
  const thr = 0.008;
  const sr = buf.sampleRate;
  let s = 0;
  while (s < data.length && Math.abs(data[s]) < thr) s++;
  let e = data.length - 1;
  while (e > s && Math.abs(data[e]) < thr) e--;
  if (s >= e || e - s < Math.round(sr * 0.03)) return { offset: 0, dur: Math.max(0.05, buf.duration) };
  const pad = Math.round(sr * 0.015);
  const st = Math.max(0, (s - pad) / sr);
  const en = Math.min(buf.duration, (e + pad) / sr);
  return { offset: st, dur: Math.max(0.05, en - st) };
}

/**
 * Schedule & render TTS clips with Pitch-Preserving WSOLA and exact Voice<->Subtitle timeline synchronization!
 * Never uses pitch-distorting playbackRate; guarantees zero overlapping speech and returns exact global [start, end] per cueIdx.
 */
function scheduleAndMixTtsClips(offline, comp, clips, segStartSec, segDur, dubSpeed = 1.0) {
  const speechWindows = [];
  const syncedTimings = new Map();
  const sortedClips = [...(clips || [])].sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
  let prevEndLocal = 0;

  for (let i = 0; i < sortedClips.length; i++) {
    const clip = sortedClips[i];
    const targetStart = Math.max(0, Number(clip.start) || 0);
    // Strictly prevent overlapping speech (NEVER start before prevEndLocal + 22ms!)
    const startAt = i === 0 ? targetStart : Math.max(targetStart, prevEndLocal + 0.022);
    if (startAt >= segDur - 0.05) continue;

    const nextTargetStart = i + 1 < sortedClips.length ? (Number(sortedClips[i + 1].start) || segDur) : segDur;
    // Measure natural gap available right after the next cue so we can borrow small slack without cutting mid-word
    let borrowSlack = 0;
    if (i + 1 < sortedClips.length) {
      const nextClip = sortedClips[i + 1];
      const nextEndEst = Math.max(nextTargetStart + 0.4, Number(nextClip.end) || (nextTargetStart + 1.2));
      const nextNextStart = i + 2 < sortedClips.length ? (Number(sortedClips[i + 2].start) || segDur) : segDur;
      const downstreamGap = Math.max(0, nextNextStart - nextEndEst);
      borrowSlack = Math.min(0.42, 0.14 + downstreamGap * 0.45);
    }

    const availSec = Math.max(0.32, nextTargetStart - startAt - 0.024);
    const { offset, dur } = trimSilenceBounds(clip.buffer);
    const safeOffset = Math.min(offset, Math.max(0, clip.buffer.duration - 0.05));

    // BOTH 'edge' and 'edge-fallback' already baked dubSpeed into server audio; VolcEngine, Gemini & Google return 1.0x!
    const rateBakedIn = clip.provider === 'edge' || clip.provider === 'edge-fallback';
    const userBaseRate = rateBakedIn ? 1.0 : Math.max(0.75, Math.min(1.45, Number(dubSpeed) || 1.0));

    let stretchRatio = userBaseRate;
    const naturalDur = dur / userBaseRate;
    if (naturalDur > availSec) {
      // Gently speed up via pitch-preserving WSOLA (up to 1.52x) while borrowing into downstream silence so sentences NEVER chop mid-word!
      const flexAvail = i + 1 < sortedClips.length ? (availSec + borrowSlack) : availSec;
      stretchRatio = Math.min(1.52, Math.max(userBaseRate, dur / Math.max(0.32, flexAvail)));
    }

    const stretchedBuf = buildPitchPreservedClipBuffer(offline, clip.buffer, safeOffset, dur, stretchRatio);
    const hardCapSec = i + 1 < sortedClips.length
      ? Math.max(0.32, (nextTargetStart + Math.max(0.24, borrowSlack + 0.12)) - startAt - 0.02)
      : Math.max(0.32, segDur - startAt);
    const playDur = Math.min(stretchedBuf.duration, hardCapSec, segDur - startAt);
    const endTime = Math.min(segDur, startAt + playDur);
    if (endTime - startAt < 0.04) continue;

    const src = offline.createBufferSource();
    src.buffer = stretchedBuf;
    src.playbackRate.value = 1.0; // Pitch is 100% preserved by WSOLA!
    const gain = offline.createGain();
    gain.gain.setValueAtTime(1.18, 0);
    gain.gain.setValueAtTime(1.18, startAt);
    if (endTime - startAt > 0.05) {
      gain.gain.setValueAtTime(1.18, Math.max(startAt, endTime - 0.024));
      gain.gain.linearRampToValueAtTime(0.0, endTime);
    }
    src.connect(gain);
    gain.connect(comp);
    src.start(startAt, 0, Math.max(0.04, endTime - startAt));

    prevEndLocal = endTime;
    speechWindows.push([startAt, endTime]);
    if (clip.cueIdx !== undefined && clip.cueIdx !== null) {
      syncedTimings.set(clip.cueIdx, {
        start: segStartSec + startAt,
        end: segStartSec + endTime,
      });
    }
  }

  return { speechWindows, syncedTimings };
}

/**
 * Mix ONLY a specific time window [segStartSec, segEndSec) from compressed ttsRawClips + origBuffer + bgmBuffer.
 * Decodes only the clips belonging to this part, stretches with Pitch-Preserving WSOLA, and reports exact spoken timings!
 */
export async function mixSegmentAudio({
  origBuffer,
  ttsRawClips = [],
  bgmBuffer,
  sfxEvents = [],
  sfxBuffers = null,
  sfxVol = 0.65,
  segStartSec = 0,
  segEndSec = 10,
  origVol = 0,
  bgmVol = 0.15,
  dubEnabled = false,
  dubSpeed = 1.0,
  sampleRate = 44100,
  audioCtx = null,
  onCueTimings = null,
  signal = null,
}) {
  const segDur = Math.max(0.5, Number(segEndSec) - Number(segStartSec));
  const segCues = dubEnabled
    ? (ttsRawClips || []).filter((c) => c?.blob && c.start >= segStartSec - 0.15 && c.start < segEndSec - 0.05)
    : [];

  // Decode ONLY this segment's TTS blobs sequentially (safe on iOS Safari!)
  const decodedClips = [];
  if (segCues.length) {
    const AC = getAudioCtxClass();
    const ownsCtx = !audioCtx || audioCtx.state === 'closed';
    const decodeCtx = ownsCtx ? new AC() : audioCtx;
    try {
      for (let i = 0; i < segCues.length; i++) {
        if (signal?.aborted) throw new Error('Đã hủy tác vụ.');
        const c = segCues[i];
        try {
          const ab = await c.blob.arrayBuffer();
          const audioBuf = await decodeAudioDataSafe(decodeCtx, ab, false);
          if (audioBuf && audioBuf.duration > 0.02) {
            decodedClips.push({
              cueIdx: c.cueIdx,
              provider: c.provider || '',
              start: Math.max(0, c.start - segStartSec),
              end: Math.max(0.05, c.end - segStartSec),
              buffer: audioBuf,
            });
          }
        } catch {}
      }
    } finally {
      if (ownsCtx) {
        try { await decodeCtx.close(); } catch {}
      }
    }
  }

  // Offset origBuffer & bgmBuffer cleanly to segStartSec!
  const totalSamples = Math.ceil(segDur * sampleRate);
  const OAC = getOfflineAudioCtxClass();
  const offline = new OAC(2, totalSamples, sampleRate);
  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -3;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.12;
  comp.connect(offline.destination);

  const { speechWindows, syncedTimings } = scheduleAndMixTtsClips(offline, comp, decodedClips, segStartSec, segDur, dubSpeed);
  onCueTimings?.(syncedTimings);

  function applyDucking(gainParam, baseGain, duckRatio) {
    gainParam.setValueAtTime(baseGain, 0);
    if (!speechWindows.length || baseGain <= 0.001 || duckRatio >= 0.999) return;
    const rawIntervals = speechWindows
      .map(([s, e]) => [Math.max(0, s - 0.08), Math.min(segDur, e + 0.14)])
      .sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const iv of rawIntervals) {
      if (!merged.length || iv[0] > merged[merged.length - 1][1] + 0.02) merged.push([iv[0], iv[1]]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
    }
    const ducked = baseGain * duckRatio;
    for (const [fadeIn, fadeOut] of merged) {
      gainParam.setTargetAtTime(ducked, fadeIn, 0.04);
      gainParam.setTargetAtTime(baseGain, fadeOut, 0.08);
    }
  }

  if (origBuffer && origVol > 0.005 && segStartSec < origBuffer.duration - 0.05) {
    const src = offline.createBufferSource();
    src.buffer = origBuffer;
    const g = offline.createGain();
    applyDucking(g.gain, origVol, dubEnabled ? 0.35 : 1.0);
    src.connect(g);
    g.connect(comp);
    const oDur = Math.min(segDur, Math.max(0.05, origBuffer.duration - segStartSec));
    src.start(0, segStartSec, oDur);
  }

  if (bgmBuffer && bgmVol > 0.005 && bgmBuffer.duration > 0.2) {
    const src = offline.createBufferSource();
    src.buffer = bgmBuffer;
    src.loop = true;
    const g = offline.createGain();
    applyDucking(g.gain, bgmVol, dubEnabled ? 0.36 : 1.0);
    src.connect(g);
    g.connect(comp);
    const bgmOffset = segStartSec % bgmBuffer.duration;
    src.start(0, bgmOffset);
    src.stop(segDur);
  }

  // v8.0.0: Smart Auto-SFX track mixed at exact cue timestamps
  if (sfxEvents?.length && sfxBuffers?.size && sfxVol > 0.01) {
    scheduleSfxEventsInOffline(offline, comp, sfxEvents, sfxBuffers, segStartSec, segDur, sfxVol, speechWindows);
  }

  const rendered = await offline.startRendering();
  // Immediately drop per-cue AudioBuffers before returning
  decodedClips.length = 0;
  return rendered;
}

/**
 * Mix Original Video Audio + Time-Aligned Vietnamese TTS + Auto-Ducked BGM into a clean 44.1kHz Stereo AudioBuffer.
 */
export async function mixMasterAudio({
  origBuffer,
  ttsClips,
  bgmBuffer,
  sfxEvents = [],
  sfxBuffers = null,
  sfxVol = 0.65,
  durationSec,
  origVol = 0,
  bgmVol = 0.15,
  dubEnabled = false,
  dubSpeed = 1.0,
  sampleRate = 44100,
  onCueTimings = null,
}) {
  const totalSec = Math.max(0.5, Number(durationSec) || 1);
  const totalSamples = Math.ceil(totalSec * sampleRate);
  const OAC = getOfflineAudioCtxClass();
  const offline = new OAC(2, totalSamples, sampleRate);

  // Master compressor to prevent clipping when voice + bgm + orig combine
  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -3;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.12;
  comp.connect(offline.destination);

  const validClips = dubEnabled ? (ttsClips || []).filter((c) => c?.buffer && c.buffer.duration > 0.02) : [];
  const { speechWindows, syncedTimings } = scheduleAndMixTtsClips(offline, comp, validClips, 0, totalSec, dubSpeed);
  onCueTimings?.(syncedTimings);

  // Helper to apply smooth ducking envelope to a GainNode (merges overlapping windows so BGM never pops mid-speech!)
  function applyDucking(gainParam, baseGain, duckRatio) {
    gainParam.setValueAtTime(baseGain, 0);
    if (!speechWindows.length || baseGain <= 0.001 || duckRatio >= 0.999) return;
    const rawIntervals = speechWindows
      .map(([s, e]) => [Math.max(0, s - 0.08), Math.min(totalSec, e + 0.14)])
      .sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const iv of rawIntervals) {
      if (!merged.length || iv[0] > merged[merged.length - 1][1] + 0.02) {
        merged.push([iv[0], iv[1]]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
      }
    }
    const ducked = baseGain * duckRatio;
    for (const [fadeIn, fadeOut] of merged) {
      gainParam.setTargetAtTime(ducked, fadeIn, 0.04);
      gainParam.setTargetAtTime(baseGain, fadeOut, 0.08);
    }
  }

  // 1. Original video audio
  if (origBuffer && origVol > 0.005) {
    const src = offline.createBufferSource();
    src.buffer = origBuffer;
    const g = offline.createGain();
    applyDucking(g.gain, origVol, dubEnabled ? 0.35 : 1.0);
    src.connect(g);
    g.connect(comp);
    src.start(0);
  }

  // 2. Looping BGM with smooth auto-ducking
  if (bgmBuffer && bgmVol > 0.005) {
    const src = offline.createBufferSource();
    src.buffer = bgmBuffer;
    src.loop = true;
    const g = offline.createGain();
    applyDucking(g.gain, bgmVol, dubEnabled ? 0.36 : 1.0);
    src.connect(g);
    g.connect(comp);
    src.start(0);
    src.stop(totalSec);
  }

  // 3. v8.0.0 Smart Auto-SFX layer
  if (sfxEvents?.length && sfxBuffers?.size && sfxVol > 0.01) {
    scheduleSfxEventsInOffline(offline, comp, sfxEvents, sfxBuffers, 0, totalSec, sfxVol, speechWindows);
  }

  return await offline.startRendering();
}

/**
 * Compute complementary kept intervals from deleted cut ranges (matching Android VideoEngine.java).
 * Supports ultra-precise anti-copyright micro-cuts down to 0.04s (e.g. 0.1s).
 */
export function computeKeptIntervals(durationSec, cuts = []) {
  const totalSec = Math.max(0.1, Number(durationSec) || 0);
  const cleaned = [];
  for (const c of (cuts || [])) {
    if (!c) continue;
    const s = Math.max(0, Math.min(totalSec, Number(c.startSec) || 0));
    const e = Math.max(0, Math.min(totalSec, Number(c.endSec) || 0));
    if (e >= s + 0.04) cleaned.push({ startSec: s, endSec: e });
  }
  cleaned.sort((a, b) => a.startSec - b.startSec);

  const merged = [];
  for (const c of cleaned) {
    if (!merged.length || c.startSec > merged[merged.length - 1].endSec + 0.01) {
      merged.push({ ...c });
    } else {
      merged[merged.length - 1].endSec = Math.max(merged[merged.length - 1].endSec, c.endSec);
    }
  }

  const keeps = [];
  let outAccum = 0;
  if (!merged.length) {
    keeps.push({ srcStart: 0, srcEnd: totalSec, outStart: 0 });
    outAccum = totalSec;
  } else {
    let cursor = 0;
    for (const c of merged) {
      if (c.startSec >= cursor + 0.04) {
        keeps.push({ srcStart: cursor, srcEnd: c.startSec, outStart: outAccum });
        outAccum += (c.startSec - cursor);
      }
      cursor = Math.max(cursor, c.endSec);
    }
    if (totalSec >= cursor + 0.04) {
      keeps.push({ srcStart: cursor, srcEnd: totalSec, outStart: outAccum });
      outAccum += (totalSec - cursor);
    }
  }

  return { keeps, outDurationSec: outAccum, cutCount: merged.length };
}

/**
 * Map an output timeline timestamp (sec) to its exact source timeline timestamp (sec) across kept intervals.
 */
export function mapOutTimeToSrcTime(outTimeSec, keeps) {
  if (!keeps || !keeps.length) return Math.max(0, outTimeSec || 0);
  const t = Math.max(0, Number(outTimeSec) || 0);
  for (let i = 0; i < keeps.length; i++) {
    const k = keeps[i];
    const segDur = k.srcEnd - k.srcStart;
    if (t <= k.outStart + segDur || i === keeps.length - 1) {
      const local = Math.max(0, Math.min(segDur, t - k.outStart));
      return Math.min(k.srcEnd, k.srcStart + local);
    }
  }
  const last = keeps[keeps.length - 1];
  return last.srcEnd;
}

/**
 * Sample-exact AudioBuffer slicing across kept intervals with 8ms cosine crossfade at splice boundaries.
 * Zero OfflineAudioContext overhead, zero audio pops on 0.1s anti-copyright micro-cuts!
 */
export function sliceAudioBufferByIntervals(audioBuffer, keeps, outDurationSec) {
  if (!audioBuffer || !keeps || !keeps.length) return audioBuffer;
  const sr = audioBuffer.sampleRate || 48000;
  const origLen = audioBuffer.length;
  if (
    keeps.length === 1 &&
    keeps[0].srcStart <= 0.005 &&
    Math.abs(keeps[0].srcEnd - audioBuffer.duration) <= 0.06
  ) {
    return audioBuffer;
  }

  const totalOutSamples = Math.max(1, Math.ceil(Math.max(0.1, outDurationSec) * sr));
  const OAC = getOfflineAudioCtxClass();
  const helperCtx = new OAC(2, 16, sr);
  const outBuf = helperCtx.createBuffer(2, totalOutSamples, sr);

  const srcCh0 = audioBuffer.getChannelData(0);
  const srcCh1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : srcCh0;
  const dstCh0 = outBuf.getChannelData(0);
  const dstCh1 = outBuf.getChannelData(1);

  const maxFade = Math.round(sr * 0.008); // 8ms raised-cosine ramp prevents micro-cut clicks

  for (let idx = 0; idx < keeps.length; idx++) {
    const k = keeps[idx];
    const srcS = Math.max(0, Math.min(origLen, Math.round(k.srcStart * sr)));
    const srcE = Math.max(srcS, Math.min(origLen, Math.round(k.srcEnd * sr)));
    const outS = Math.max(0, Math.min(totalOutSamples, Math.round(k.outStart * sr)));
    const copyLen = Math.min(srcE - srcS, totalOutSamples - outS);
    if (copyLen <= 0) continue;

    const fadeInN = idx > 0 ? Math.min(maxFade, Math.floor(copyLen / 4)) : 0;
    const fadeOutN = idx < keeps.length - 1 ? Math.min(maxFade, Math.floor(copyLen / 4)) : 0;

    for (let i = 0; i < copyLen; i++) {
      let gain = 1.0;
      if (fadeInN > 0 && i < fadeInN) {
        gain *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeInN);
      }
      if (fadeOutN > 0 && i >= copyLen - fadeOutN) {
        const rem = copyLen - 1 - i;
        gain *= 0.5 - 0.5 * Math.cos((Math.PI * rem) / fadeOutN);
      }
      dstCh0[outS + i] = srcCh0[srcS + i] * gain;
      dstCh1[outS + i] = srcCh1[srcS + i] * gain;
    }
  }

  return outBuf;
}
